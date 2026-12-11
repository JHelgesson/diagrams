use super::{
    model::{AiProvider, AiSettings, AppSettings, OpenAiSettings, SettingsView},
    service::SettingsService,
};
use std::fs;
use tempfile::TempDir;

#[test]
fn returns_default_settings_without_a_config_file() {
    let temp = TempDir::new().unwrap();
    let service = SettingsService::new(temp.path().join("app")).unwrap();

    assert_eq!(service.get().unwrap(), AppSettings::default());
}

#[test]
fn saves_and_loads_selected_model() {
    let temp = TempDir::new().unwrap();
    let root = temp.path().join("app");
    let service = SettingsService::new(root.clone()).unwrap();
    let settings = AppSettings {
        ai: AiSettings {
            ollama: super::model::OllamaSettings {
                enabled: true,
                model: Some("qwen2.5-coder:7b".into()),
            },
            ..Default::default()
        },
        diagram_defaults: Default::default(),
    };

    service.save(&settings).unwrap();

    assert_eq!(service.get().unwrap(), settings);
    let content = fs::read_to_string(root.join("config.json")).unwrap();
    assert!(content.contains("\"enabled\": true"));
    assert!(content.contains("\"model\": \"qwen2.5-coder:7b\""));
}

#[test]
fn reports_invalid_json() {
    let temp = TempDir::new().unwrap();
    let root = temp.path().join("app");
    let service = SettingsService::new(root.clone()).unwrap();
    fs::write(root.join("config.json"), "{ invalid").unwrap();

    let error = service.get().unwrap_err();
    assert_eq!(error.code, "invalidConfig");
    assert!(error.message.contains("config.json"));
}

#[test]
fn loads_legacy_settings_without_diagram_defaults() {
    let temp = TempDir::new().unwrap();
    let root = temp.path().join("app");
    fs::create_dir_all(&root).unwrap();
    fs::write(
        root.join("config.json"),
        r#"{"ollama":{"enabled":true,"model":"legacy"}}"#,
    )
    .unwrap();

    let settings = SettingsService::new(root).unwrap().get().unwrap();
    assert!(settings.diagram_defaults.is_empty());
    assert_eq!(settings.ai.provider, AiProvider::Ollama);
    assert_eq!(settings.ai.ollama.model.as_deref(), Some("legacy"));
}

#[test]
fn keeps_the_key_for_the_same_endpoint_and_clears_it_when_the_endpoint_changes() {
    let temp = TempDir::new().unwrap();
    let service = SettingsService::new(temp.path().join("app")).unwrap();
    let mut ai = AiSettings {
        provider: AiProvider::OpenAiCompatible,
        open_ai: OpenAiSettings {
            enabled: true,
            base_url: "https://example.test/llm/v1/".into(),
            model: Some(" test-model ".into()),
            ..Default::default()
        },
        ..Default::default()
    };
    service
        .save_ai_settings(ai.clone(), Some("synthetic-test-key".into()))
        .unwrap();
    service.save_ai_settings(ai.clone(), None).unwrap();
    service
        .save_ai_settings(AiSettings::default(), None)
        .unwrap();
    let persisted = service.get().unwrap();
    assert_eq!(
        persisted.ai.open_ai.api_key.as_deref(),
        Some("synthetic-test-key")
    );
    assert_eq!(persisted.ai.open_ai.model.as_deref(), Some("test-model"));

    let view = serde_json::to_value(SettingsView::from(persisted)).unwrap();
    assert_eq!(view["provider"], "ollama");
    assert_eq!(view["hasOpenAiApiKey"], true);
    assert!(view["openAi"].get("apiKey").is_none());

    ai.open_ai.base_url = "https://other.example.test/v1".into();
    service.save_ai_settings(ai.clone(), None).unwrap();
    assert!(service.get().unwrap().ai.open_ai.api_key.is_none());
    service
        .save_ai_settings(ai.clone(), Some("another-test-key".into()))
        .unwrap();
    service.save_ai_settings(ai, Some(String::new())).unwrap();
    assert!(service.get().unwrap().ai.open_ai.api_key.is_none());
}
