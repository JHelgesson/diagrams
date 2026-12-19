use super::{
    error::SettingsError,
    model::{AiSettings, DiagramConfigOverrides, MarkdownTemplate, SettingsView},
    service::SettingsService,
};
use tauri::{AppHandle, Manager};

pub(crate) fn service(app: &AppHandle) -> Result<SettingsService, SettingsError> {
    let home = app
        .path()
        .home_dir()
        .map_err(|error| SettingsError::io("resolve home directory", error))?;
    SettingsService::new(home.join(".kumi-diagrams"))
}

#[tauri::command]
pub fn get_settings(app: AppHandle) -> Result<SettingsView, SettingsError> {
    Ok(service(&app)?.get()?.into())
}

#[tauri::command]
pub fn save_settings(
    app: AppHandle,
    settings: AiSettings,
    api_key: Option<String>,
) -> Result<SettingsView, SettingsError> {
    Ok(service(&app)?.save_ai_settings(settings, api_key)?.into())
}

#[tauri::command]
pub fn save_global_diagram_defaults(
    app: AppHandle,
    defaults: DiagramConfigOverrides,
) -> Result<SettingsView, SettingsError> {
    Ok(service(&app)?.save_diagram_defaults(defaults)?.into())
}


#[tauri::command]
pub fn save_markdown_template(
    app: AppHandle,
    id: Option<String>,
    name: String,
    source: String,
) -> Result<Vec<MarkdownTemplate>, SettingsError> {
    service(&app)?.save_markdown_template(id, name, source)
}
