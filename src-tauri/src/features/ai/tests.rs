use super::{
    commands::{generate_with, GenerationTarget},
    diagram_chat::build_messages,
    error::AiError,
    model::{ChatMessage, ChatRole, DiagramChatMode},
    open_ai,
    prompts::{build_prompt, clean_mermaid_response},
};

#[test]
fn diagram_chat_includes_the_current_source_and_keeps_previous_turns() {
    let source = "flowchart LR\n A[\"Ready\"] --> B";
    let messages = build_messages(
        source,
        vec![
            ChatMessage {
                role: ChatRole::User,
                content: "What is step A?".into(),
            },
            ChatMessage {
                role: ChatRole::Assistant,
                content: "It is the start.".into(),
            },
            ChatMessage {
                role: ChatRole::User,
                content: "Rename it to Start.".into(),
            },
        ],
        DiagramChatMode::Ask,
        &[],
        None,
    )
    .unwrap();
    assert!(matches!(messages[0].role, ChatRole::System));
    assert!(messages[0].content.contains("`mermaid replace`"));
    assert!(messages[0].content.contains("select Edit context"));
    assert!(!messages[0]
        .content
        .contains("The selected edit target is the Mermaid diagram"));
    assert_eq!(messages[1].content, "What is step A?");
    assert_eq!(messages[2].content, "It is the start.");
    assert!(messages[3]
        .content
        .contains(&serde_json::json!(source).to_string()));
    assert!(messages[3].content.ends_with("Rename it to Start."));
}

#[test]
fn diagram_chat_tells_the_model_when_the_user_selected_propose_change() {
    let messages = build_messages(
        "flowchart LR\nA --> B",
        vec![ChatMessage {
            role: ChatRole::User,
            content: "Add C".into(),
        }],
        DiagramChatMode::Propose,
        &[],
        None,
    )
    .unwrap();
    assert!(matches!(messages[0].role, ChatRole::System));
    assert!(messages[0]
        .content
        .contains("The selected edit target is the Mermaid diagram"));
    assert!(messages[1].content.ends_with("Add C"));
}
use crate::features::settings::model::{
    AiProvider, AiSettings, AppSettings, OllamaSettings, OpenAiSettings,
};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    time::Duration,
};

fn enabled_settings() -> AppSettings {
    AppSettings {
        ai: AiSettings {
            ollama: OllamaSettings {
                enabled: true,
                model: Some("test-model:latest".into()),
            },
            ..Default::default()
        },
        ..Default::default()
    }
}

#[test]
fn builds_prompt_from_bundled_template() {
    let prompt = build_prompt("API connected to PostgreSQL")
        .unwrap()
        .combined();

    assert!(prompt.contains("API connected to PostgreSQL"));
    assert!(prompt.contains("Mermaid"));
}

#[test]
fn removes_mermaid_markdown_fences() {
    assert_eq!(
        clean_mermaid_response("```mermaid\nflowchart LR\n  A --> B\n```").unwrap(),
        "flowchart LR\n  A --> B"
    );
    assert_eq!(
        clean_mermaid_response("sequenceDiagram\n  A->>B: Hello").unwrap(),
        "sequenceDiagram\n  A->>B: Hello"
    );
}

#[test]
fn rejects_empty_response() {
    assert_eq!(
        clean_mermaid_response("  ").unwrap_err().code,
        "emptyResponse"
    );
}

#[test]
fn generates_with_selected_model_and_cleans_response() {
    let result = tauri::async_runtime::block_on(generate_with(
        enabled_settings(),
        "A calls B",
        |provider, prompt| async move {
            assert!(
                matches!(provider, GenerationTarget::Ollama(model) if model == "test-model:latest")
            );
            assert!(prompt.user.contains("A calls B"));
            Ok("```mermaid\nflowchart LR\n  A --> B\n```".into())
        },
    ))
    .unwrap();

    assert_eq!(result, "flowchart LR\n  A --> B");
}

#[test]
fn rejects_disabled_ollama_without_calling_client() {
    let error = tauri::async_runtime::block_on(generate_with(
        AppSettings::default(),
        "diagram",
        |_, _| async { panic!("client should not be called") },
    ))
    .unwrap_err();

    assert_eq!(error.code, "ollamaDisabled");
}

#[test]
fn rejects_missing_model_without_calling_client() {
    let settings = AppSettings {
        ai: AiSettings {
            ollama: OllamaSettings {
                enabled: true,
                model: None,
            },
            ..Default::default()
        },
        ..Default::default()
    };
    let error = tauri::async_runtime::block_on(generate_with(settings, "diagram", |_, _| async {
        panic!("client should not be called")
    }))
    .unwrap_err();

    assert_eq!(error.code, "modelNotSelected");
}

fn mock_open_ai(
    api_key: Option<&'static str>,
) -> (AppSettings, std::thread::JoinHandle<serde_json::Value>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let server = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        let mut reader = BufReader::new(&stream);
        let mut request_line = String::new();
        reader.read_line(&mut request_line).unwrap();
        assert!(request_line.starts_with("POST /custom/v1/chat/completions "));

        let mut authorization = None;
        let mut length = 0;
        loop {
            let mut header = String::new();
            if reader.read_line(&mut header).unwrap() == 0 || header == "\r\n" {
                break;
            }
            match header.trim_end().split_once(':') {
                Some((name, value)) if name.eq_ignore_ascii_case("authorization") => {
                    authorization = Some(value.trim().to_owned());
                }
                Some((name, value)) if name.eq_ignore_ascii_case("content-length") => {
                    length = value.trim().parse().unwrap();
                }
                _ => {}
            }
        }
        assert_eq!(authorization, api_key.map(|key| format!("Bearer {key}")));
        let mut body = vec![0; length];
        reader.read_exact(&mut body).unwrap();
        let request: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(request["model"], "fixture-model");
        assert_eq!(request["stream"], false);
        assert_eq!(request["messages"][0]["role"], "system");
        let body = serde_json::json!({"choices": [{"message": {"content": "```mermaid\nflowchart LR\n A --> B\n```"}}]}).to_string();
        write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
        request
    });
    let settings = AppSettings {
        ai: AiSettings {
            provider: AiProvider::OpenAiCompatible,
            open_ai: OpenAiSettings {
                enabled: true,
                base_url: format!("http://{address}/custom/v1/"),
                model: Some("fixture-model".into()),
                api_key: api_key.map(str::to_owned),
            },
            ..Default::default()
        },
        ..Default::default()
    };
    (settings, server)
}

#[test]
fn open_ai_compatible_generation_uses_the_configured_endpoint_and_optional_key() {
    for api_key in [None, Some("synthetic-test-key")] {
        let (settings, server) = mock_open_ai(api_key);
        let source = tauri::async_runtime::block_on(generate_with(
            settings,
            "  A calls B  ",
            |target, prompt| async move {
                let GenerationTarget::OpenAi(target) = target else {
                    panic!("expected OpenAI-compatible provider")
                };
                open_ai::generate(target, prompt).await
            },
        ))
        .unwrap();
        assert_eq!(source, "flowchart LR\n A --> B");
        let request = server.join().unwrap();
        assert!(request["messages"][1]["content"]
            .as_str()
            .unwrap()
            .contains("A calls B"));
    }
}

#[test]
fn likec4_sends_model_rules_and_compact_history_to_the_open_ai_endpoint() {
    use super::{
        diagram_chat::send_messages,
        model_chat::{messages, ModelQuestion},
    };
    let previous = serde_json::json!({
        "summary": "Ny vårdcentral",
        "changes": [{"path":"model.c4","content":"model { vårdcentral = system 'Vårdcentral' }"}]
    });
    let history =
        serde_json::from_value::<Vec<super::model::DiagramChatExchange>>(serde_json::json!([{
            "question":"Skapa en vårdcentral", "mode":"propose","source":"{}",
            "reply": format!("```json\n{previous}\n```")
        }]))
        .unwrap();
    let mut question: ModelQuestion = serde_json::from_value(serde_json::json!({
        "question":"Lägg till en tjänst","mode":"propose","activeFile":"model.c4","view":"index",
        "expected":{
            "specification.c4":"specification { element system\n element verksamhetstjanst }",
            "model.c4":"model { app = system 'Ärenden' }"
        },"diagnostics":"","contextPaths":[]
    }))
    .unwrap();
    for repair in [false, true] {
        if repair {
            question.question = "Fix proposal".into();
            question.repair = Some(super::model_chat::ModelRepair {
                proposal: history[0].reply.clone(),
                diagnostics: "model.c4:9 · unexpected character: ->å<-".into(),
            });
        }
        let (settings, server) = mock_open_ai(None);
        let outgoing = messages(&question, &history, &[]).unwrap();
        let target = super::commands::generation_target(settings).unwrap();
        tauri::async_runtime::block_on(send_messages(target, outgoing)).unwrap();
        let body = server.join().unwrap();
        let sent = body["messages"].as_array().unwrap();
        let system = sent[0]["content"].as_str().unwrap();
        assert!(system.contains("[A-Za-z][A-Za-z0-9_]*"));
        assert!(system.contains("Use the exact declared element kinds"));
        assert!(system.contains("Build C1 and C2 as views of the same model."));
        assert!(system.contains("Suggest or add a new C3 view only when the user asks"));
        let last = sent.last().unwrap();
        assert_eq!(last["role"], "user");
        let text = last["content"].as_str().unwrap();
        assert!(text.contains("Ärenden"));
        assert!(text.contains("element verksamhetstjanst"));
        assert!(text.ends_with("Return one JSON proposal."));
        if repair {
            assert_eq!(sent.len(), 2);
            assert_eq!(text.matches("vårdcentral = system").count(), 1);
            assert!(text.contains("model.c4:9"));
            let payload: serde_json::Value =
                serde_json::from_str(text.lines().nth(1).unwrap()).unwrap();
            assert_eq!(payload["failedProposalAndErrors"]["proposal"], previous);
        } else {
            assert_eq!(sent.len(), 4);
            let summary = sent[2]["content"].as_str().unwrap();
            assert!(summary.contains("Ny vårdcentral") && summary.contains("model.c4"));
            assert!(!summary.contains("vårdcentral = system"));
            assert!(text.contains("Lägg till en tjänst"));
        }
    }
}

#[test]
fn propagates_client_errors() {
    let error = tauri::async_runtime::block_on(generate_with(
        enabled_settings(),
        "diagram",
        |_, _| async { Err(AiError::new("testError", "Generation failed")) },
    ))
    .unwrap_err();

    assert_eq!(error.code, "testError");
}

#[test]
fn context_proposals_include_the_selected_file_and_request_a_markdown_replacement() {
    use crate::features::projects::model::ContextDocument;

    let documents = [
        ContextDocument {
            path: "team/decisions.md".into(),
            source: "# Decision\nUse the calendar.".into(),
        },
        ContextDocument {
            path: "shared.md".into(),
            source: "# Vocabulary".into(),
        },
    ];
    let messages = build_messages(
        "flowchart LR",
        vec![ChatMessage {
            role: ChatRole::User,
            content: "Add the second decision".into(),
        }],
        DiagramChatMode::Propose,
        &documents,
        Some(&documents[0].path),
    )
    .unwrap();

    assert!(messages[0].content.contains("markdown replace"));
    assert!(messages[0]
        .content
        .contains("Never return a top-level `mermaid replace`"));
    assert!(!messages[0]
        .content
        .contains("The selected edit target is the Mermaid diagram"));
    assert!(messages[1]
        .content
        .contains(&serde_json::json!(documents[0]).to_string()));
    assert!(messages[1]
        .content
        .contains("Editable Markdown file (JSON)"));
    assert!(messages[1]
        .content
        .contains("Mermaid diagram for reference"));
    assert_eq!(
        messages[1]
            .content
            .matches(&serde_json::json!(documents[0]).to_string())
            .count(),
        1,
    );
    let (_, citation_map) = messages[1]
        .content
        .split_once("Citation map (JSON):\n")
        .unwrap();
    let citations: serde_json::Value =
        serde_json::from_str(citation_map.lines().next().unwrap()).unwrap();
    assert_eq!(citations[0]["path"], "team/decisions.md");
    assert_eq!(citations[0]["link"], "project-reference:1");
    assert!(messages[1].content.contains("Other Markdown references"));
}
#[test]
fn likec4_messages_have_the_whole_model_scope_and_separate_edit_modes() {
    use super::{
        model::DiagramChatExchange,
        model_chat::{messages, ModelQuestion},
    };
    use crate::features::projects::model::ContextDocument;
    let context = ContextDocument {
        path: "team/notes.md".into(),
        source: "Reference notes".into(),
    };
    let mut request: ModelQuestion = serde_json::from_value(serde_json::json!({
        "question":"Add a queue","mode":"propose","activeFile":"model.c4","view":"internals",
        "expected":{"model.c4":"model {}","views/main.c4":"views {}","likec4.config.json":"{}"},
        "diagnostics":"Missing queue","contextPaths":[context.path]
    }))
    .unwrap();
    let history = vec![DiagramChatExchange {
        question: "What is a queue?".into(),
        reply: "Earlier reply".into(),
        source: "{}".into(),
        mode: DiagramChatMode::Ask,
        interrupted: false,
        context_paths: vec![],
        context_target: None,
    }];
    let result = messages(&request, &history, std::slice::from_ref(&context)).unwrap();
    assert!(result[0].content.contains("\"operation\":\"create\""));
    assert_eq!(result[2].content, "Earlier reply");
    for text in [
        "model.c4",
        "views/main.c4",
        "internals",
        "likec4.config.json",
        "Reference notes",
        "Missing queue",
        "Add a queue",
    ] {
        assert!(result[3].content.contains(text));
    }
    request.mode = DiagramChatMode::Ask;
    request.repair = None;
    assert!(!messages(&request, &[], &[]).unwrap()[0]
        .content
        .contains("\"operation\""));
    request.context_target = Some(context.path.clone());
    let result = messages(&request, &[], &[context]).unwrap();
    assert!(result[0].content.contains("markdown replace"));
    assert!(!result[0].content.contains("\"operation\""));
    request
        .expected
        .insert("large.c4".into(), "a".repeat(300_000));
    assert!(messages(&request, &[], &[]).is_err());
}

#[test]
fn likec4_conversations_follow_directory_identity_not_file_or_folder_names() {
    use super::{chat_history::ChatHistory, model::DiagramChatExchange};
    let temp = tempfile::tempdir().unwrap();
    let projects = temp.path().join("projects");
    let service =
        crate::features::projects::service::ProjectService::new(projects.clone()).unwrap();
    service.create_project("Example").unwrap();
    service.create_likec4_model("Example", "", "model").unwrap();
    let config = "model/likec4.config.json";
    let dir = projects.join("Example/model");
    let storage = temp.path().join("history");
    let history = ChatHistory::new(
        &storage,
        service.model_identity("Example", config).unwrap().id,
    );
    history
        .append(DiagramChatExchange {
            question: "Test".into(),
            reply: "response".into(),
            source: "{}".into(),
            mode: DiagramChatMode::Ask,
            interrupted: false,
            context_paths: vec!["team.md".into()],
            context_target: None,
        })
        .unwrap();
    let moved = projects.join("Example/renamed");
    std::fs::rename(&dir, &moved).unwrap();
    let id = service
        .model_identity("Example", "renamed/likec4.config.json")
        .unwrap()
        .id;
    let turns = ChatHistory::new(&storage, id).read().unwrap();

    service.create_likec4_model("Example", "", "model").unwrap();
    let other = service.model_identity("Example", config).unwrap().id;
    assert!(ChatHistory::new(&storage, other).read().unwrap().is_empty());
    assert_eq!(turns[0].question, "Test");
    assert_eq!(
        serde_json::to_value(&turns[0]).unwrap()["contextPaths"][0],
        "team.md"
    );
}
