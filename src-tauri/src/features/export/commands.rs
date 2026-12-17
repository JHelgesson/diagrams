use super::{
    error::ExportError,
    model::{PngMetadata, PngOptions},
    renderer,
};
use std::path::PathBuf;
use tauri::AppHandle;
use tauri_plugin_clipboard_manager::ClipboardExt;

#[tauri::command]
pub fn print_markdown(window: tauri::WebviewWindow) -> Result<(), ExportError> {
    #[cfg(target_os = "macos")]
    let result = window.print();
    #[cfg(not(target_os = "macos"))]
    let result = window.eval("window.print()");
    result.map_err(|error| ExportError::new("print_failed", error.to_string()))
}

#[tauri::command]
pub async fn inspect_diagram_png(
    svg: String,
    options: PngOptions,
) -> Result<PngMetadata, ExportError> {
    tauri::async_runtime::spawn_blocking(move || renderer::inspect(&svg, options))
        .await
        .map_err(|error| ExportError::new("render_task_failed", error.to_string()))?
}

#[tauri::command]
pub async fn save_diagram_png(
    svg: String,
    path: PathBuf,
    options: PngOptions,
) -> Result<PngMetadata, ExportError> {
    tauri::async_runtime::spawn_blocking(move || {
        let rendered = renderer::render(&svg, options)?;
        std::fs::write(&path, &rendered.encoded).map_err(|error| {
            ExportError::new(
                "write_failed",
                format!("Could not write {}: {error}", path.display()),
            )
        })?;
        Ok(rendered.metadata)
    })
    .await
    .map_err(|error| ExportError::new("render_task_failed", error.to_string()))?
}

#[tauri::command]
pub async fn copy_diagram_png(
    app: AppHandle,
    svg: String,
    options: PngOptions,
) -> Result<PngMetadata, ExportError> {
    let rendered = tauri::async_runtime::spawn_blocking(move || renderer::render(&svg, options))
        .await
        .map_err(|error| ExportError::new("render_task_failed", error.to_string()))??;

    let image = tauri::image::Image::new_owned(
        rendered.rgba,
        rendered.metadata.width,
        rendered.metadata.height,
    );
    app.clipboard()
        .write_image(&image)
        .map_err(|error| ExportError::new("clipboard_failed", error.to_string()))?;

    Ok(rendered.metadata)
}

/// Excalidraw renders its own lettering and embedded images in the webview.
/// Preserve that output instead of re-rendering it through the Mermaid renderer.
#[tauri::command]
pub async fn export_drawing(
    app: AppHandle,
    path: Option<PathBuf>,
    data: String,
) -> Result<(), ExportError> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    if let Some(path) = path.as_ref() {
        if path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("svg"))
            && data.trim_start().starts_with("<svg ")
        {
            return std::fs::write(path, data)
                .map_err(|e| ExportError::new("write_failed", e.to_string()));
        }
        if !path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("png"))
        {
            return Err(ExportError::new(
                "invalid_path",
                "Choose a PNG or SVG file.",
            ));
        }
    }
    let png = STANDARD
        .decode(data)
        .map_err(|e| ExportError::new("invalid_png", e.to_string()))?;
    if !png.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err(ExportError::new("invalid_png", "Expected a PNG image."));
    }
    if let Some(path) = path {
        return std::fs::write(path, png)
            .map_err(|e| ExportError::new("write_failed", e.to_string()));
    }
    let image = tauri::image::Image::from_bytes(&png)
        .map_err(|e| ExportError::new("invalid_png", e.to_string()))?;
    app.clipboard()
        .write_image(&image)
        .map_err(|e| ExportError::new("clipboard_failed", e.to_string()))
}
