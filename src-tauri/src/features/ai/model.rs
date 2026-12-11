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
}
