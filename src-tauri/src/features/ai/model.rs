use crate::features::projects::model::ContextDocument;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OllamaModel {
    pub name: String,
}

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ChatRole {
    System,
    User,
    Assistant,
}

#[derive(Deserialize, Serialize)]
pub struct ChatMessage {
    pub role: ChatRole,
    pub content: String,
}

#[derive(Default)]
pub(crate) struct AiReply {
    pub text: String,
    pub interrupted: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DiagramChatMode {
    #[default]
    Ask,
    Propose,
}

#[derive(Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct DiagramChatExchange {
    pub question: String,
    pub reply: String,
    pub source: String,
    #[serde(default)]
    pub interrupted: bool,
    #[serde(default)]
    pub mode: DiagramChatMode,
    #[serde(
        default,
        rename = "contextPaths",
        alias = "context_paths",
        skip_serializing_if = "Vec::is_empty"
    )]
    pub context_paths: Vec<String>,
    #[serde(
        default,
        rename = "contextTarget",
        alias = "context_target",
        skip_serializing_if = "Option::is_none"
    )]
    pub context_target: Option<ContextDocument>,
}
