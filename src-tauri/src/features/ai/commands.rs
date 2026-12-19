use super::{
    chat_history::{ChatHistory, ChatTranscript},
    diagram_chat,
    error::AiError,
    model::{ChatMessage, ChatRole, DiagramChatExchange, DiagramChatMode, OllamaModel},
    open_ai::{self, OpenAiTarget},
    prompts::{build_prompt, clean_mermaid_response, DiagramPrompt},
};
use crate::features::{
    projects::commands::service as project_service,
    settings::{
        commands::service as settings_service,
        model::{AiProvider, AppSettings},
    },
};
use ollama_rs::{generation::completion::request::GenerationRequest, models::ModelOptions, Ollama};
use std::future::Future;
use tauri::{AppHandle, Manager};

#[tauri::command]
pub async fn list_ollama_models() -> Result<Vec<OllamaModel>, AiError> {
    let models = Ollama::default()
        .list_local_models()
        .await
        .map_err(AiError::ollama)?;

    Ok(models
        .into_iter()
        .map(|model| OllamaModel { name: model.name })
        .collect())
}

#[tauri::command]
pub async fn generate_diagram(app: AppHandle, description: String) -> Result<String, AiError> {
    generate_with(
        load_settings(&app)?,
        &description,
        |target, prompt| async move {
            match target {
                GenerationTarget::Ollama(model) => {
                    let options = ModelOptions::default().temperature(0.2).num_predict(700);
                    let response = Ollama::default()
                        .generate(
                            GenerationRequest::new(model, prompt.combined())
                                .options(options)
                                .think(false),
                        )
                        .await
                        .map_err(AiError::ollama)?;
                    Ok(response.response)
                }
                GenerationTarget::OpenAi(target) => open_ai::generate(target, prompt).await,
            }
        },
    )
    .await
}

#[tauri::command]
pub fn get_diagram_chat_history(
    app: AppHandle,
    project: String,
    path: String,
) -> Result<ChatTranscript, AiError> {
    diagram_history(&app, &project, &path)?.transcript()
}

#[tauri::command]
pub async fn chat_about_diagram(
    app: AppHandle,
    project: String,
    path: String,
    source: String,
    question: String,
    mode: Option<DiagramChatMode>,
    context_paths: Option<Vec<String>>,
    reference_paths: Option<Vec<String>>,
    context_target: Option<String>,
) -> Result<Vec<DiagramChatExchange>, AiError> {
    let mode = mode.unwrap_or_default();
    let target = generation_target(load_settings(&app)?)?;
    let history = diagram_history(&app, &project, &path)?;
    let mut messages = history
        .read()?
        .into_iter()
        .flat_map(|exchange| {
            let content = if let Some(file) = &exchange.context_target {
                format!(
                    "Previous turn · Markdown context edit ({})\n{}",
                    file.path, exchange.question
                )
            } else if exchange.mode == DiagramChatMode::Propose {
                format!(
                    "Previous turn · Mermaid diagram edit\n{}",
                    exchange.question
                )
            } else {
                exchange.question
            };
            [
                ChatMessage {
                    role: ChatRole::User,
                    content,
                },
                ChatMessage {
                    role: ChatRole::Assistant,
                    content: exchange.reply,
                },
            ]
        })
        .collect::<Vec<_>>();
    messages.push(ChatMessage {
        role: ChatRole::User,
        content: question.clone(),
    });
    let context_paths = context_paths.unwrap_or_default();
    if context_target
        .as_ref()
        .is_some_and(|path| !context_paths.contains(path))
    {
        return Err(AiError::new(
            "contextTargetMissing",
            "Select an editable Markdown file from the folder context.",
        ));
    }
    let context = project_service(&app)
        .and_then(|service| {
            service.context_documents(
                &project,
                &path,
                context_paths,
                reference_paths.unwrap_or_default(),
            )
        })
        .map_err(|error| AiError::new(error.code, error.message))?;
    let selected_target = context_target
        .as_ref()
        .map(|path| {
            context
                .iter()
                .find(|file| &file.path == path)
                .cloned()
                .ok_or_else(|| {
                    AiError::new(
                        "contextTargetMissing",
                        "Include the target Markdown file before asking for a context change.",
                    )
                })
        })
        .transpose()?;
    let reply = diagram_chat::complete(
        target,
        &source,
        messages,
        mode,
        &context,
        context_target.as_deref(),
    )
    .await?;
    history.append(DiagramChatExchange {
        question,
        reply: reply.text,
        source,
        interrupted: reply.interrupted,
        mode,
        context_paths: context.into_iter().map(|file| file.path).collect(),
        context_target: selected_target,
    })
}

fn diagram_history(app: &AppHandle, project: &str, path: &str) -> Result<ChatHistory, AiError> {
    let diagram = project_service(app)
        .and_then(|service| {
            service.diagram_file(project, path)?;
            service.visual_identity(project, path)
        })
        .map_err(|error| AiError::new(error.code, error.message))?;
    let directory = app.path().app_local_data_dir().map_err(|error| {
        AiError::new(
            "chatHistoryError",
            format!("Could not locate the chat history directory: {error}"),
        )
    })?;
    Ok(ChatHistory::new(
        &directory.join("diagram-chats"),
        diagram.id,
    ))
}

fn load_settings(app: &AppHandle) -> Result<AppSettings, AiError> {
    settings_service(app)
        .and_then(|service| service.get())
        .map_err(|error| AiError::new(error.code, error.message))
}

pub(crate) enum GenerationTarget {
    Ollama(String),
    OpenAi(OpenAiTarget),
}

pub(super) fn generation_target(settings: AppSettings) -> Result<GenerationTarget, AiError> {
    match settings.ai.provider {
        AiProvider::Ollama => {
            let ollama = settings.ai.ollama;
            if !ollama.enabled {
                return Err(AiError::new(
                    "ollamaDisabled",
                    "Ollama is disabled in settings.",
                ));
            }
            let model = ollama
                .model
                .filter(|model| !model.trim().is_empty())
                .ok_or_else(|| {
                    AiError::new("modelNotSelected", "Select an Ollama model in settings.")
                })?;
            Ok(GenerationTarget::Ollama(model))
        }
        AiProvider::OpenAiCompatible => {
            let open_ai = settings.ai.open_ai;
            if !open_ai.enabled {
                return Err(AiError::new(
                    "openAiDisabled",
                    "OpenAI-compatible generation is disabled in settings.",
                ));
            }
            let endpoint = open_ai
                .chat_endpoint()
                .map_err(|message| AiError::new("invalidBaseUrl", message))?;
            let model = open_ai
                .model
                .filter(|model| !model.trim().is_empty())
                .ok_or_else(|| AiError::new("modelNotSelected", "Enter a model ID in settings."))?;
            Ok(GenerationTarget::OpenAi(OpenAiTarget {
                endpoint,
                model,
                api_key: open_ai.api_key,
            }))
        }
    }
}

pub(crate) async fn generate_with<F, Fut>(
    settings: AppSettings,
    description: &str,
    generate: F,
) -> Result<String, AiError>
where
    F: FnOnce(GenerationTarget, DiagramPrompt) -> Fut,
    Fut: Future<Output = Result<String, AiError>>,
{
    let target = generation_target(settings)?;
    let prompt = build_prompt(description.trim())?;
    let response = generate(target, prompt).await?;

    clean_mermaid_response(&response)
}
fn model_history(app: &AppHandle, project: &str, config: &str) -> Result<ChatHistory, AiError> {
    let model = project_service(app)
        .and_then(|service| service.model_identity(project, config))
        .map_err(|e| AiError::new(e.code, e.message))?;
    let storage = app
        .path()
        .app_local_data_dir()
        .map_err(|e| AiError::new("modelHistory", e.to_string()))?;
    Ok(ChatHistory::new(&storage.join("likec4-chats"), model.id))
}

#[tauri::command]
pub fn likec4_chat_history(
    app: AppHandle,
    project: String,
    config: String,
) -> Result<ChatTranscript, AiError> {
    let mut transcript = model_history(&app, &project, &config)?.transcript()?;
    transcript.current = super::model_chat::display_history(transcript.current);
    transcript.recovered = transcript
        .recovered
        .into_iter()
        .map(super::model_chat::display_history)
        .collect();
    Ok(transcript)
}

#[tauri::command]
pub async fn chat_about_likec4(
    app: AppHandle,
    project: String,
    config: String,
    request: super::model_chat::ModelQuestion,
) -> Result<Vec<DiagramChatExchange>, AiError> {
    let target = generation_target(load_settings(&app)?)?;
    let history = model_history(&app, &project, &config)?;
    let service = project_service(&app).map_err(|e| AiError::new(e.code, e.message))?;
    if service
        .model_sources(&project, &config)
        .map_err(|e| AiError::new(e.code, e.message))?
        != request.expected
    {
        return Err(AiError::new(
            "modelChanged",
            "The model changed on disk. Refresh Files before sending.",
        ));
    }
    let context = service
        .context_documents(
            &project,
            &config,
            request.context_paths.clone(),
            request.reference_paths.clone(),
        )
        .map_err(|e| AiError::new(e.code, e.message))?;
    let selected = request
        .context_target
        .as_ref()
        .map(|path| {
            context
                .iter()
                .find(|f| &f.path == path && request.context_paths.contains(path))
                .cloned()
                .ok_or_else(|| {
                    AiError::new(
                        "contextMissing",
                        "Select a Markdown file in the model's context.",
                    )
                })
        })
        .transpose()?;
    let turns = super::model_chat::display_history(history.read()?);
    let messages = super::model_chat::messages(&request, &turns, &context)?;
    let reply = diagram_chat::send_messages(target, messages).await?;
    history
        .append(DiagramChatExchange {
            question: request.question,
            reply: reply.text,
            source: serde_json::to_string(&request.expected)
                .map_err(|e| AiError::new("modelHistory", e.to_string()))?,
            interrupted: reply.interrupted,
            mode: request.mode,
            context_paths: context.into_iter().map(|file| file.path).collect(),
            context_target: selected,
        })
        .map(super::model_chat::display_history)
}
