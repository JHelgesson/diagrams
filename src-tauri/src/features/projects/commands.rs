use super::{
    error::ProjectError,
    model::{
        ContextSelection, CreateEntryRequest, EntryKind, Project, ProjectDiagramConfig,
        RenameEntryRequest, TreeNode,
    },
    service::ProjectService,
    versions::{DiagramVersion, VersionHistory, VersionReason},
};
use crate::features::settings::model::DiagramConfigOverrides;
use tauri::{AppHandle, Manager};

pub(crate) fn service(app: &AppHandle) -> Result<ProjectService, ProjectError> {
    let home = app
        .path()
        .home_dir()
        .map_err(|error| ProjectError::io("resolve home directory", error))?;
    ProjectService::new(home.join(".kumi-diagrams"))
}

pub(crate) fn recover_history(app: &AppHandle) -> Result<(), ProjectError> {
    let local_data = app
        .path()
        .app_local_data_dir()
        .map_err(|error| ProjectError::io("resolve local data directory", error))?;
    crate::features::history_recovery::recover(&service(app)?, &local_data)
}

fn version_history(
    app: &AppHandle,
    project: &str,
    path: &str,
) -> Result<VersionHistory, ProjectError> {
    let diagram = service(app)?.visual_identity(project, path)?;
    let local_data = app
        .path()
        .app_local_data_dir()
        .map_err(|error| ProjectError::io("resolve version history directory", error))?;
    Ok(VersionHistory::new(
        local_data.join("diagram-versions"),
        diagram.id,
    ))
}

#[tauri::command]
pub fn list_diagram_versions(
    app: AppHandle,
    project: String,
    path: String,
) -> Result<Vec<DiagramVersion>, ProjectError> {
    version_history(&app, &project, &path)?.read()
}

#[tauri::command]
pub fn save_diagram_version(
    app: AppHandle,
    project: String,
    path: String,
    source: String,
    reason: VersionReason,
) -> Result<(), ProjectError> {
    version_history(&app, &project, &path)?.checkpoint(source, reason)
}

#[tauri::command]
pub fn list_projects(app: AppHandle) -> Result<Vec<Project>, ProjectError> {
    service(&app)?.list_projects()
}

#[tauri::command]
pub fn create_project(app: AppHandle, name: String) -> Result<Project, ProjectError> {
    service(&app)?.create_project(&name)
}

#[tauri::command]
pub fn list_project_tree(app: AppHandle, project: String) -> Result<Vec<TreeNode>, ProjectError> {
    service(&app)?.list_project_tree(&project)
}

#[tauri::command]
pub fn read_diagram(app: AppHandle, project: String, path: String) -> Result<String, ProjectError> {
    service(&app)?.read_diagram(&project, &path)
}

#[tauri::command]
pub fn create_likec4_model(
    app: AppHandle,
    project: String,
    folder: String,
    name: String,
) -> Result<TreeNode, ProjectError> {
    service(&app)?.create_likec4_model(&project, &folder, &name)
}

#[tauri::command]
pub fn read_likec4_model(
    app: AppHandle,
    project: String,
    path: String,
) -> Result<Vec<super::model::ContextDocument>, ProjectError> {
    service(&app)?.read_likec4_model(&project, &path)
}

#[tauri::command]
pub fn write_likec4_file(
    app: AppHandle,
    project: String,
    path: String,
    expected: String,
    content: String,
) -> Result<(), ProjectError> {
    service(&app)?.write_likec4_file(&project, &path, &expected, &content)
}

#[tauri::command]
pub fn write_drawing(
    app: AppHandle,
    project: String,
    path: String,
    expected: String,
    content: String,
) -> Result<(), ProjectError> {
    service(&app)?.write_drawing(&project, &path, &expected, &content)
}

#[tauri::command]
pub fn write_diagram(
    app: AppHandle,
    project: String,
    path: String,
    content: String,
) -> Result<(), ProjectError> {
    service(&app)?.write_diagram(&project, &path, &content)
}

#[tauri::command]
pub fn get_project_diagram_config(
    app: AppHandle,
    project: String,
) -> Result<ProjectDiagramConfig, ProjectError> {
    service(&app)?.get_diagram_config(&project)
}

#[tauri::command]
pub fn save_project_diagram_defaults(
    app: AppHandle,
    project: String,
    defaults: DiagramConfigOverrides,
) -> Result<ProjectDiagramConfig, ProjectError> {
    service(&app)?.save_project_diagram_defaults(&project, defaults)
}

#[tauri::command]
pub fn save_diagram_overrides(
    app: AppHandle,
    project: String,
    path: String,
    overrides: DiagramConfigOverrides,
) -> Result<ProjectDiagramConfig, ProjectError> {
    service(&app)?.save_diagram_overrides(&project, &path, overrides)
}

#[tauri::command]
pub fn create_entry(
    app: AppHandle,
    project: String,
    request: CreateEntryRequest,
) -> Result<TreeNode, ProjectError> {
    service(&app)?.create_entry(&project, request)
}

#[tauri::command]
pub fn rename_entry(
    app: AppHandle,
    project: String,
    request: RenameEntryRequest,
) -> Result<String, ProjectError> {
    service(&app)?.rename_entry(&project, request)
}

#[tauri::command]
pub fn move_entry_to_trash(
    app: AppHandle,
    project: String,
    path: String,
    kind: EntryKind,
) -> Result<(), ProjectError> {
    service(&app)?.move_entry_to_trash(&project, &path, kind)
}

#[tauri::command]
pub fn read_context_file(
    app: AppHandle,
    project: String,
    path: String,
) -> Result<String, ProjectError> {
    service(&app)?.read_context(&project, &path)
}

#[tauri::command]
pub fn write_context_file(
    app: AppHandle,
    project: String,
    path: String,
    expected: String,
    content: String,
) -> Result<(), ProjectError> {
    service(&app)?.write_context(&project, &path, &expected, &content)
}

#[tauri::command]
pub fn create_context_file(
    app: AppHandle,
    project: String,
    folder: String,
    name: String,
    content: Option<String>,
) -> Result<TreeNode, ProjectError> {
    service(&app)?.create_context(&project, &folder, &name, content)
}

#[tauri::command]
pub fn save_context_selection(
    app: AppHandle,
    project: String,
    folder: String,
    selection: ContextSelection,
) -> Result<(), ProjectError> {
    service(&app)?.save_context_selection(&project, &folder, selection)
}

fn model_storage(app: &AppHandle) -> Result<std::path::PathBuf, ProjectError> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|e| ProjectError::io("locate model history", e))?
        .join("likec4-versions"))
}

#[tauri::command]
pub fn likec4_versions(
    app: AppHandle,
    project: String,
    config: String,
    save: bool,
) -> Result<Vec<DiagramVersion>, ProjectError> {
    service(&app)?.model_versions(&project, &config, model_storage(&app)?, save)
}

#[tauri::command]
pub fn apply_likec4_changes(
    app: AppHandle,
    project: String,
    config: String,
    expected: super::model::ModelSources,
    edit: super::model::ModelEdit,
) -> Result<(), ProjectError> {
    service(&app)?.apply_model(&project, &config, model_storage(&app)?, expected, edit)
}
