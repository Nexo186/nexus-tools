#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;

const TEXT_EXTENSIONS: &[&str] = &["txt", "md", "markdown", "html", "htm", "json", "csv"];
const JSON_EXTENSIONS: &[&str] = &["json"];

fn filters_for(kind: &str) -> (&'static str, &'static [&'static str]) {
    match kind {
        "json" => ("JSON", JSON_EXTENSIONS),
        _ => ("Text documents", TEXT_EXTENSIONS),
    }
}

#[tauri::command]
fn pick_file(kind: String) -> Option<String> {
    let (name, extensions) = filters_for(&kind);
    rfd::FileDialog::new()
        .add_filter(name, extensions)
        .add_filter("All files", &["*"])
        .pick_file()
        .map(|path| path.display().to_string())
}

#[tauri::command]
fn read_file(path: String) -> Result<String, String> {
    let path = PathBuf::from(path);
    let metadata = std::fs::metadata(&path).map_err(|error| format!("Could not read {}: {error}", path.display()))?;
    if !metadata.is_file() {
        return Err("That path is not a file.".into());
    }
    if metadata.len() > 50 * 1024 * 1024 {
        return Err("That file is too large for the editor (limit 50 MB).".into());
    }
    std::fs::read_to_string(&path).map_err(|error| format!("Could not read {}: {error}", path.display()))
}

#[tauri::command]
fn save_file(default_name: String, content: String, kind: String) -> Result<Option<String>, String> {
    let (name, extensions) = filters_for(&kind);
    let Some(path) = rfd::FileDialog::new()
        .set_file_name(&default_name)
        .add_filter(name, extensions)
        .add_filter("All files", &["*"])
        .save_file()
    else {
        return Ok(None);
    };
    std::fs::write(&path, content).map_err(|error| format!("Could not save {}: {error}", path.display()))?;
    Ok(Some(path.display().to_string()))
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![pick_file, read_file, save_file])
        .run(tauri::generate_context!())
        .expect("error while running the NEXUS Tauri prototype");
}
