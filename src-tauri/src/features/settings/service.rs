use super::{
    error::SettingsError,
    model::{AiProvider, AiSettings, AppSettings, DiagramConfigOverrides, MarkdownTemplate},
};
use crate::utils::filesystem::{create_directory_all, path_exists, read_text_file};
use std::{io::Write, path::PathBuf, sync::Mutex};
use tempfile::NamedTempFile;

static SETTINGS_WRITES: Mutex<()> = Mutex::new(());

pub struct SettingsService {
    root: PathBuf,
}

impl SettingsService {
    pub fn new(root: PathBuf) -> Result<Self, SettingsError> {
        create_directory_all(&root)
            .map_err(|error| SettingsError::io("create application directory", error))?;
        Ok(Self { root })
    }

    pub fn get(&self) -> Result<AppSettings, SettingsError> {
        let path = self.path();
        if !path_exists(&path).map_err(|error| SettingsError::io("inspect config.json", error))? {
            return Ok(AppSettings::default());
        }

        let content =
            read_text_file(&path).map_err(|error| SettingsError::io("read config.json", error))?;
        let settings: AppSettings = serde_json::from_str(&content).map_err(|error| {
            SettingsError::new(
                "invalidConfig",
                format!("Could not parse config.json: {error}"),
            )
        })?;
        settings
            .diagram_defaults
            .validate()
            .map_err(|message| SettingsError::new("invalidConfig", message))?;
        Ok(settings)
    }

    pub fn save(&self, settings: &AppSettings) -> Result<(), SettingsError> {
        settings
            .diagram_defaults
            .validate()
            .map_err(|message| SettingsError::new("invalidConfig", message))?;
        let content = serde_json::to_string_pretty(settings)
            .map_err(|error| SettingsError::io("serialize settings", error))?;
        let mut file = NamedTempFile::new_in(&self.root)
            .map_err(|error| SettingsError::io("create a temporary settings file", error))?;
        writeln!(file, "{content}")
            .map_err(|error| SettingsError::io("write config.json", error))?;
        file.persist(self.path())
            .map_err(|error| SettingsError::io("replace config.json", error))?;
        Ok(())
    }

    pub fn save_ai_settings(
        &self,
        input: AiSettings,
        api_key: Option<String>,
    ) -> Result<AppSettings, SettingsError> {
        let _lock = SETTINGS_WRITES
            .lock()
            .map_err(|error| SettingsError::io("lock settings", error))?;
        let mut settings = self.get()?;
        settings.ai.provider = input.provider;
        match input.provider {
            AiProvider::Ollama => settings.ai.ollama = input.ollama,
            AiProvider::OpenAiCompatible => {
                let mut open_ai = input.open_ai;
                open_ai.base_url = open_ai.base_url.trim().trim_end_matches('/').to_owned();
                open_ai.model = open_ai
                    .model
                    .map(|model| model.trim().to_owned())
                    .filter(|model| !model.is_empty());
                let endpoint = if open_ai.base_url.is_empty() {
                    None
                } else {
                    Some(
                        open_ai
                            .chat_endpoint()
                            .map_err(|message| SettingsError::new("invalidBaseUrl", message))?,
                    )
                };
                if open_ai.enabled && (endpoint.is_none() || open_ai.model.is_none()) {
                    return Err(SettingsError::new(
                        "incompleteOpenAiSettings",
                        "Enter a base URL and model ID to enable AI generation.",
                    ));
                }

                let same_endpoint =
                    endpoint.is_some() && endpoint == settings.ai.open_ai.chat_endpoint().ok();
                open_ai.api_key = match api_key {
                    Some(key) if !key.trim().is_empty() => {
                        if endpoint.is_none() {
                            return Err(SettingsError::new(
                                "missingBaseUrl",
                                "Enter a base URL before saving an API key.",
                            ));
                        }
                        let key = key.trim();
                        if !key.bytes().all(|byte| matches!(byte, 0x21..=0x7e)) {
                            return Err(SettingsError::new(
                                "invalidApiKey",
                                "Enter an API key without spaces or line breaks.",
                            ));
                        }
                        Some(key.to_owned())
                    }
                    None if same_endpoint => settings.ai.open_ai.api_key.take(),
                    _ => None,
                };
                settings.ai.open_ai = open_ai;
            }
        }
        self.save(&settings)?;
        Ok(settings)
    }

    pub fn save_diagram_defaults(
        &self,
        defaults: DiagramConfigOverrides,
    ) -> Result<AppSettings, SettingsError> {
        let _lock = SETTINGS_WRITES
            .lock()
            .map_err(|error| SettingsError::io("lock settings", error))?;
        defaults
            .validate()
            .map_err(|message| SettingsError::new("invalidConfig", message))?;
        let mut settings = self.get()?;
        settings.diagram_defaults = defaults;
        self.save(&settings)?;
        Ok(settings)
    }

    pub fn save_markdown_template(
        &self,
        id: Option<String>,
        name: String,
        source: String,
    ) -> Result<Vec<MarkdownTemplate>, SettingsError> {
        let name = name.trim();
        if name.is_empty() || source.trim().is_empty() {
            return Err(SettingsError::new(
                "incompleteTemplate",
                "Enter a template name and Markdown content.",
            ));
        }
        let _lock = SETTINGS_WRITES
            .lock()
            .map_err(|error| SettingsError::io("lock settings", error))?;
        let mut settings = self.get()?;
        let templates = &mut settings.markdown_templates;
        let name_key = name.to_lowercase();
        if templates.iter().any(|template| {
            Some(&template.id) != id.as_ref() && template.name.to_lowercase() == name_key
        }) {
            return Err(SettingsError::new("duplicateTemplateName", "A template already has this name."));
        }
        if let Some(id) = id {
            let template = templates.iter_mut().find(|template| template.id == id)
                .ok_or_else(|| SettingsError::new("templateMissing", "This template no longer exists."))?;
            template.name = name.to_owned();
            template.source = source;
        } else {
            templates.push(MarkdownTemplate {
                id: uuid::Uuid::new_v4().to_string(),
                name: name.to_owned(),
                source,
            });
        }
        self.save(&settings)?;
        Ok(settings.markdown_templates)
    }

    fn path(&self) -> PathBuf {
        self.root.join("config.json")
    }
}
