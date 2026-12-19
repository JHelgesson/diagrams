use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DiagramTheme {
    Studio,
    Default,
    Base,
    Dark,
    Forest,
    Neutral,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DiagramFontFamily {
    JetbrainsMono,
    SystemSans,
    SystemSerif,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DiagramBackground {
    Transparent,
    White,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum MermaidLook {
    Classic,
    HandDrawn,
    Neo,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum MermaidCurve {
    Basis,
    Linear,
    Rounded,
    Step,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommonDiagramConfigOverrides {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub theme: Option<DiagramTheme>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_family: Option<DiagramFontFamily>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background: Option<DiagramBackground>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MermaidConfigOverrides {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub look: Option<MermaidLook>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub curve: Option<MermaidCurve>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiagramTypeConfigOverrides {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mermaid: Option<MermaidConfigOverrides>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiagramConfigOverrides {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub common: Option<CommonDiagramConfigOverrides>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub types: Option<DiagramTypeConfigOverrides>,
}

impl DiagramConfigOverrides {
    pub fn validate(&self) -> Result<(), &'static str> {
        Ok(())
    }

    pub fn is_empty(&self) -> bool {
        self == &Self::default()
    }
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(flatten)]
    pub ai: AiSettings,
    #[serde(default)]
    pub diagram_defaults: DiagramConfigOverrides,
    #[serde(default = "example_markdown_templates")]
    pub markdown_templates: Vec<MarkdownTemplate>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            ai: AiSettings::default(),
            diagram_defaults: DiagramConfigOverrides::default(),
            markdown_templates: example_markdown_templates(),
        }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct MarkdownTemplate {
    pub id: String,
    pub name: String,
    pub source: String,
}

fn example_markdown_templates() -> Vec<MarkdownTemplate> {
    [
        ("use-case", "Use case", include_str!("templates/use-case.md")),
        ("adr", "Architecture Decision Record", include_str!("templates/adr.md")),
    ]
    .into_iter()
    .map(|(id, name, source)| MarkdownTemplate {
        id: id.into(),
        name: name.into(),
        source: source.into(),
    })
    .collect()
}

#[derive(Debug, Clone, Copy, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum AiProvider {
    #[default]
    Ollama,
    OpenAiCompatible,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct AiSettings {
    pub provider: AiProvider,
    pub ollama: OllamaSettings,
    pub open_ai: OpenAiSettings,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OllamaSettings {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub model: Option<String>,
}

#[derive(Clone, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct OpenAiSettings {
    pub enabled: bool,
    pub base_url: String,
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub api_key: Option<String>,
}

impl fmt::Debug for OpenAiSettings {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("OpenAiSettings")
            .field("enabled", &self.enabled)
            .field("base_url", &self.base_url)
            .field("model", &self.model)
            .field("has_api_key", &self.api_key.is_some())
            .finish()
    }
}

impl OpenAiSettings {
    pub fn chat_endpoint(&self) -> Result<reqwest::Url, &'static str> {
        let mut url = reqwest::Url::parse(self.base_url.trim().trim_end_matches('/'))
            .map_err(|_| "Enter an absolute API base URL, such as https://api.openai.com/v1.")?;
        if !matches!(url.scheme(), "http" | "https")
            || !url.has_host()
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err(
                "Use an HTTP or HTTPS base URL without credentials, a query, or a fragment.",
            );
        }
        url.path_segments_mut()
            .map_err(|_| "The API base URL cannot be used to build a chat endpoint.")?
            .pop_if_empty()
            .extend(["chat", "completions"]);
        Ok(url)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
    #[serde(flatten)]
    settings: AppSettings,
    has_open_ai_api_key: bool,
}

impl From<AppSettings> for SettingsView {
    fn from(mut settings: AppSettings) -> Self {
        let has_open_ai_api_key = settings.ai.open_ai.api_key.take().is_some();
        Self {
            settings,
            has_open_ai_api_key,
        }
    }
}
