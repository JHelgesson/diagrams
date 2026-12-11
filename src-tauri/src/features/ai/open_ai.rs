use super::{
    error::AiError,
    model::{AiReply, ChatMessage, ChatRole},
    prompts::DiagramPrompt,
};
use reqwest::{redirect::Policy, Client, StatusCode, Url};
use serde::Deserialize;
use serde_json::json;
use std::{error::Error, time::Duration};

pub(crate) struct OpenAiTarget {
    pub endpoint: Url,
    pub model: String,
    pub api_key: Option<String>,
}

#[derive(Deserialize)]
struct Completion {
    choices: Vec<Choice>,
}

#[derive(Deserialize)]
struct Choice {
    message: Message,
    finish_reason: Option<String>,
}

#[derive(Deserialize)]
struct Message {
    content: Option<String>,
}

impl From<Choice> for AiReply {
    fn from(choice: Choice) -> Self {
        Self {
            text: choice.message.content.unwrap_or_default(),
            interrupted: matches!(
                choice.finish_reason.as_deref(),
                Some("length" | "content_filter")
            ),
        }
    }
}

pub async fn generate(target: OpenAiTarget, prompt: DiagramPrompt) -> Result<String, AiError> {
    complete(
        target,
        vec![
            ChatMessage {
                role: ChatRole::System,
                content: prompt.system,
            },
            ChatMessage {
                role: ChatRole::User,
                content: prompt.user,
            },
        ],
    )
    .await
    .map(|reply| reply.text)
}

pub(crate) async fn complete(
    target: OpenAiTarget,
    messages: Vec<ChatMessage>,
) -> Result<AiReply, AiError> {
    let client = Client::builder()
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|_| {
            AiError::new(
                "openAiUnavailable",
                "Could not initialize the OpenAI-compatible client.",
            )
        })?;
    let mut request = client.post(target.endpoint).json(&json!({
        "model": target.model,
        "messages": messages,
        "stream": false,
    }));
    if let Some(api_key) = target.api_key {
        request = request.bearer_auth(api_key);
    }

    let response = request.send().await.map_err(request_error)?;
    let status = response.status();
    match status {
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => {
            return Err(AiError::new(
                "openAiAuthentication",
                "The endpoint denied access. Check the API key and model permissions.",
            ));
        }
        StatusCode::NOT_FOUND => {
            return Err(AiError::new(
                "openAiNotFound",
                "The endpoint or model was not found. Check the base URL and model ID.",
            ));
        }
        status if !status.is_success() => {
            return Err(AiError::new(
                "openAiHttpError",
                format!("The OpenAI-compatible endpoint returned HTTP {status}."),
            ));
        }
        _ => {}
    }

    let completion = response.json::<Completion>().await.map_err(|_| {
        AiError::new(
            "invalidOpenAiResponse",
            "The endpoint did not return an OpenAI-compatible chat completion.",
        )
    })?;
    Ok(completion
        .choices
        .into_iter()
        .next()
        .map(AiReply::from)
        .unwrap_or_default())
}

fn request_error(error: reqwest::Error) -> AiError {
    if error.is_timeout() {
        return AiError::new(
            "openAiTimeout",
            "The OpenAI-compatible endpoint took too long to respond.",
        );
    }
    // Hyper wraps DNS failures with this description. Keep the error chain out of the UI.
    if std::iter::successors(error.source(), |source| (*source).source())
        .any(|source| source.to_string() == "dns error")
    {
        return AiError::new(
            "openAiDns",
            "Could not resolve the endpoint hostname. Check the base URL and connect to your VPN if the endpoint requires it.",
        );
    }
    AiError::new(
        "openAiUnavailable",
        "Could not reach the OpenAI-compatible endpoint. Check your network connection and the base URL.",
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_provider_interruption_status() {
        for (finish_reason, interrupted) in
            [("stop", false), ("length", true), ("content_filter", true)]
        {
            let choice: Choice = serde_json::from_value(json!({
                "message": { "content": "A reply" },
                "finish_reason": finish_reason,
            }))
            .unwrap();
            let reply = AiReply::from(choice);
            assert_eq!(reply.text, "A reply");
            assert_eq!(reply.interrupted, interrupted);
        }
    }
}
