fn main() {
    // Docier's pages come from its own server, which counts as a remote page,
    // so the window may call only commands declared here and granted in
    // capabilities/default.json.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["opened_backup_name", "take_opened_backup"]),
    ))
    .expect("failed to run tauri-build");
}
