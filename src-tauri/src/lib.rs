mod features;
mod shell;
mod utils;

use features::{ai, export, projects::commands, settings};
use shell::commands as shell_commands;
use tauri::Manager;

fn application_context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(shell::AppState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            if let Err(error) = commands::recover_history(app.handle()) {
                eprintln!("{}", error.message);
            }
            shell::setup(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<shell::AppState>();
                if shell::should_hide_on_close(window.label(), state.is_exiting()) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_projects,
            commands::create_project,
            commands::list_project_tree,
            commands::read_diagram,
            commands::write_diagram,
            export::commands::export_drawing,
            commands::write_drawing,
            commands::likec4_versions,
            commands::apply_likec4_changes,
            ai::commands::likec4_chat_history,
            ai::commands::chat_about_likec4,
            commands::write_likec4_file,
            commands::read_likec4_model,
            commands::create_likec4_model,
            commands::read_context_file,
            commands::write_context_file,
            commands::create_context_file,
            commands::save_context_selection,
            commands::list_diagram_versions,
            commands::save_diagram_version,
            commands::get_project_diagram_config,
            commands::save_project_diagram_defaults,
            commands::save_diagram_overrides,
            commands::create_entry,
            commands::rename_entry,
            commands::move_entry_to_trash,
            settings::commands::get_settings,
            settings::commands::save_settings,
            settings::commands::save_global_diagram_defaults,
            settings::commands::save_markdown_template,
            ai::commands::list_ollama_models,
            ai::commands::generate_diagram,
            ai::commands::get_diagram_chat_history,
            ai::commands::chat_about_diagram,
            export::commands::inspect_diagram_png,
            export::commands::save_diagram_png,
            export::commands::copy_diagram_png,
            export::commands::print_markdown,
            shell_commands::set_current_project,
            shell_commands::get_current_project,
            shell_commands::finish_quick_add,
            shell_commands::cancel_quick_add
        ])
        .run(application_context())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    #[test]
    fn editor_commands_are_allowed_only_in_the_main_window() {
        let mut context = super::application_context();
        let authority = context.runtime_authority_mut();
        let origin = tauri::ipc::Origin::Local;

        for command in [
            "read_context_file",
            "write_context_file",
            "export_drawing",
            "print_markdown",
            "write_drawing",
            "likec4_versions",
            "apply_likec4_changes",
            "likec4_chat_history",
            "chat_about_likec4",
            "write_likec4_file",
            "read_likec4_model",
            "create_likec4_model",
            "create_context_file",
            "save_markdown_template",
            "save_context_selection",
        ] {
            assert!(
                authority
                    .resolve_access(command, "main", "main", &origin)
                    .is_some(),
                "{command} must be available in the main window"
            );
            assert!(
                authority
                    .resolve_access(command, "quick-add", "quick-add", &origin)
                    .is_none(),
                "{command} must remain unavailable in Quick Add"
            );
        }
    }
}
