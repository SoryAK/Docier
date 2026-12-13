use std::fs::{self, File};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

const PACKAGED_PORT: u16 = 47321;

#[cfg(windows)]
const NODE_BINARY: &str = "node.exe";
#[cfg(not(windows))]
const NODE_BINARY: &str = "node";

struct ServerChild(Mutex<Option<Child>>);

/// A .docier backup that Windows handed Docier, from File Explorer, waiting
/// for the window to take it into the restore window.
#[derive(Default)]
struct OpenedBackup(Mutex<Option<PathBuf>>);

/// Same limit as the server's restore, so a file too large to restore isn't read.
const MAX_BACKUP_BYTES: u64 = 512 * 1024 * 1024;
const OPENED_BACKUP_EVENT: &str = "docier://opened-backup";

/// The .docier file among the arguments Windows started Docier with, if any.
fn backup_arg<I: IntoIterator<Item = String>>(args: I) -> Option<PathBuf> {
    args.into_iter()
        .skip(1)
        .map(PathBuf::from)
        .find(|path| {
            path.extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case("docier"))
        })
}

fn keep_opened_backup(app: &tauri::AppHandle, args: Vec<String>) -> bool {
    let Some(path) = backup_arg(args) else {
        return false;
    };
    if let Some(state) = app.try_state::<OpenedBackup>() {
        *state.0.lock().expect("opened backup lock") = Some(path);
    }
    true
}

/// The name of the opened backup, without taking it.
#[tauri::command]
fn opened_backup_name(state: tauri::State<OpenedBackup>) -> Option<String> {
    let path = state.0.lock().expect("opened backup lock").clone()?;
    path.file_name().map(|name| name.to_string_lossy().into_owned())
}

/// Hands the opened backup's bytes to the window once; empty when there is none
/// or it can't be read, and the restore window then simply doesn't open with it.
#[tauri::command]
fn take_opened_backup(state: tauri::State<OpenedBackup>) -> tauri::ipc::Response {
    let path = state.0.lock().expect("opened backup lock").take();
    let bytes = path
        .filter(|path| fs::metadata(path).is_ok_and(|meta| meta.is_file() && meta.len() <= MAX_BACKUP_BYTES))
        .and_then(|path| fs::read(path).ok())
        .unwrap_or_default();
    tauri::ipc::Response::new(bytes)
}

fn bundled_server(app: &tauri::App) -> Result<(PathBuf, PathBuf, PathBuf), String> {
    let mut roots = Vec::new();
    if let Ok(dir) = app.path().resource_dir() {
        roots.push(dir);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            roots.push(exe_dir.to_path_buf());
            // Linux packages install under the product name; older installs used Proforna.
            roots.push(exe_dir.join("../lib/Docier"));
            roots.push(exe_dir.join("../lib/docier"));
            roots.push(exe_dir.join("../lib/Proforna"));
            roots.push(exe_dir.join("../lib/proforna"));
        }
    }
    if let Ok(appdir) = std::env::var("APPDIR") {
        let appdir = PathBuf::from(appdir);
        roots.push(appdir.join("usr/lib/Docier"));
        roots.push(appdir.join("usr/lib/docier"));
        roots.push(appdir.join("usr/lib/Proforna"));
        roots.push(appdir.join("usr/lib/proforna"));
    }
    for root in roots {
        for prefix in [root.join("resources"), root] {
            let node = prefix.join(NODE_BINARY);
            let server = prefix.join("server.mjs");
            let web = prefix.join("web");
            if node.is_file() && server.is_file() && web.is_dir() {
                return Ok((plain_path(node), plain_path(server), plain_path(web)));
            }
        }
    }
    Err("Docier could not find its local server. Reinstall Docier.".into())
}

/// Windows can give the install folder as `\\?\C:\...`. Node can't start a
/// script from a path written that way, so pass the ordinary `C:\...` form.
fn plain_path(path: PathBuf) -> PathBuf {
    let text = path.to_string_lossy();
    match text.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC\\") => PathBuf::from(rest.to_string()),
        _ => path,
    }
}

/// The vault lives in the system's data folder under the product name:
/// `%APPDATA%\Docier` on Windows, `~/.local/share/Docier` on Linux.
fn vault_dir(app: &tauri::App) -> Result<PathBuf, String> {
    let data = app.path().data_dir().map_err(|err| err.to_string())?;
    Ok(plain_path(data.join("Docier")))
}

/// Linux packages built before the rename kept the vault in
/// `<data dir>/dev.proforna.desktop/proforna.sqlite`. Copy it once into the
/// new folder so an existing career opens; the old files are left alone.
fn copy_old_vault(app: &tauri::App, vault: &std::path::Path) -> Result<(), String> {
    let old = app.path().data_dir().map_err(|err| err.to_string())?.join("dev.proforna.desktop");
    migrate_vault(&old, vault)
}

/// The database is put in place last, and its presence is what marks the copy
/// done. A copy that stops partway leaves no database behind, so the next
/// launch copies again, skipping uploads that already arrived.
fn migrate_vault(old: &std::path::Path, vault: &std::path::Path) -> Result<(), String> {
    if vault.join("docier.sqlite").exists() || !old.join("proforna.sqlite").is_file() {
        return Ok(());
    }
    copy_dir(&old.join("uploads"), &vault.join("uploads"))
        .map_err(|err| format!("could not copy your earlier uploads: {err}"))?;
    let suffixes: Vec<&str> = ["", "-wal", "-shm"]
        .into_iter()
        .filter(|suffix| old.join(format!("proforna.sqlite{suffix}")).is_file())
        .collect();
    for suffix in &suffixes {
        fs::copy(
            old.join(format!("proforna.sqlite{suffix}")),
            vault.join(format!("docier.sqlite{suffix}.part")),
        )
        .map_err(|err| format!("could not copy your earlier vault: {err}"))?;
    }
    // The journal files first, the database itself last.
    for suffix in suffixes.iter().rev() {
        fs::rename(
            vault.join(format!("docier.sqlite{suffix}.part")),
            vault.join(format!("docier.sqlite{suffix}")),
        )
        .map_err(|err| format!("could not finish copying your earlier vault: {err}"))?;
    }
    Ok(())
}

fn copy_dir(from: &std::path::Path, to: &std::path::Path) -> std::io::Result<()> {
    if !from.is_dir() {
        return Ok(());
    }
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else if !target.exists() {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

fn start_server(app: &tauri::App) -> Result<Child, String> {
    let (node, server, web) = bundled_server(app)?;
    let vault = vault_dir(app)?;
    fs::create_dir_all(&vault).map_err(|err| format!("could not create {}: {err}", vault.display()))?;
    copy_old_vault(app, &vault)?;
    let log = File::create(vault.join("server.log")).map_err(|err| err.to_string())?;
    let log_err = log.try_clone().map_err(|err| err.to_string())?;
    let mut command = Command::new(node);
    command
        .arg(server)
        .current_dir(&vault)
        .env("HOST", "127.0.0.1")
        .env("PORT", PACKAGED_PORT.to_string())
        .env("DATABASE_PATH", vault.join("docier.sqlite"))
        .env("UPLOADS_DIR", vault.join("uploads"))
        .env("PROFORNA_STATIC_ROOT", web)
        // The server stops by itself when this pipe closes: when the window
        // closes, and when the system closes it because Docier died.
        .env("DOCIER_EXIT_ON_STDIN_CLOSE", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::from(log))
        .stderr(Stdio::from(log_err));
    platform::prepare(&mut command);
    let child = command
        .spawn()
        .map_err(|err| format!("could not start the local server: {err}"))?;
    platform::tie_to_app(&child)?;
    Ok(child)
}

fn port_open(port: u16) -> bool {
    TcpStream::connect(("127.0.0.1", port)).is_ok()
}

fn wait_for_server(child: &mut Child, log: &std::path::Path) -> Result<(), String> {
    let deadline = Instant::now() + Duration::from_secs(15);
    while Instant::now() < deadline {
        if let Ok(Some(status)) = child.try_wait() {
            return Err(format!(
                "The local server stopped ({status}). Details are in {}.",
                log.display()
            ));
        }
        if port_open(PACKAGED_PORT) {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(100));
    }
    Err(format!(
        "The local server did not start in time. Details are in {}.",
        log.display()
    ))
}

fn show_packaged_app(app: &tauri::App) -> Result<(), String> {
    if port_open(PACKAGED_PORT) {
        return Err(format!(
            "Another program is using port {PACKAGED_PORT}, which Docier needs. Close it and open Docier again."
        ));
    }
    let mut child = start_server(app)?;
    let log = vault_dir(app)?.join("server.log");
    if let Err(err) = wait_for_server(&mut child, &log) {
        let _ = child.kill();
        let _ = child.wait();
        return Err(err);
    }
    app.manage(ServerChild(Mutex::new(Some(child))));
    let home = format!("http://127.0.0.1:{PACKAGED_PORT}/");
    navigate(app, "app", &home)?;
    show_window(app.handle());
    Ok(())
}

/// The window starts hidden so nothing shows until the server answers.
fn show_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("app") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn navigate(app: &tauri::App, label: &str, url: &str) -> Result<(), String> {
    let Some(window) = app.get_webview_window(label) else {
        return Ok(());
    };
    let parsed = url.parse::<tauri::Url>().map_err(|err| err.to_string())?;
    window.navigate(parsed).map_err(|err| err.to_string())
}

fn stop_server(app: &tauri::AppHandle) {
    let Some(state) = app.try_state::<ServerChild>() else {
        return;
    };
    let Some(mut child) = state.0.lock().expect("server lock").take() else {
        return;
    };
    // Closing stdin asks the server to close the database and exit.
    drop(child.stdin.take());
    let deadline = Instant::now() + Duration::from_secs(3);
    while Instant::now() < deadline {
        if let Ok(Some(_)) = child.try_wait() {
            return;
        }
        thread::sleep(Duration::from_millis(50));
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(target_os = "linux")]
mod platform {
    use std::os::unix::process::CommandExt;
    use std::process::{Child, Command};

    pub fn prepare(command: &mut Command) {
        // If Docier dies without closing the pipe, the kernel stops the server.
        unsafe {
            command.pre_exec(|| {
                if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL) != 0 {
                    return Err(std::io::Error::last_os_error());
                }
                if libc::getppid() == 1 {
                    libc::raise(libc::SIGKILL);
                }
                Ok(())
            });
        }
    }

    pub fn tie_to_app(_child: &Child) -> Result<(), String> {
        Ok(())
    }

    pub fn alert(message: &str) {
        eprintln!("Docier: {message}");
    }
}

#[cfg(windows)]
mod platform {
    use std::os::windows::io::AsRawHandle;
    use std::os::windows::process::CommandExt;
    use std::process::{Child, Command};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    pub fn prepare(command: &mut Command) {
        command.creation_flags(CREATE_NO_WINDOW);
    }

    /// Puts the server in a job that Windows ends when Docier's last handle to
    /// it closes, so the server stops even if Docier is killed. The handle is
    /// kept open for Docier's whole life on purpose.
    pub fn tie_to_app(child: &Child) -> Result<(), String> {
        unsafe {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if job.is_null() {
                return Err(format!("could not create a job: {}", std::io::Error::last_os_error()));
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            ) == 0
            {
                return Err(format!("could not set up the job: {}", std::io::Error::last_os_error()));
            }
            if AssignProcessToJobObject(job, child.as_raw_handle() as _) == 0 {
                return Err(format!(
                    "could not tie the server to Docier: {}",
                    std::io::Error::last_os_error()
                ));
            }
        }
        Ok(())
    }

    pub fn alert(message: &str) {
        let wide = |text: &str| text.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
        let text = wide(message);
        let title = wide("Docier");
        unsafe {
            MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), MB_OK | MB_ICONERROR);
        }
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
mod platform {
    use std::process::{Child, Command};

    pub fn prepare(_command: &mut Command) {}

    pub fn tie_to_app(_child: &Child) -> Result<(), String> {
        Ok(())
    }

    pub fn alert(message: &str) {
        eprintln!("Docier: {message}");
    }
}

pub fn run() {
    tauri::Builder::default()
        // Opening Docier again brings the open window forward instead of
        // starting a second server. Registered first, as the plugin requires.
        // A .docier file opened while Docier is open arrives here too, and goes
        // to the open window's restore window.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if keep_opened_backup(app, args) {
                let _ = app.emit_to("app", OPENED_BACKUP_EVENT, ());
            }
            show_window(app);
        }))
        .manage(OpenedBackup::default())
        .invoke_handler(tauri::generate_handler![opened_backup_name, take_opened_backup])
        .setup(|app| {
            keep_opened_backup(app.handle(), std::env::args().collect());
            #[cfg(not(debug_assertions))]
            if let Err(message) = show_packaged_app(app) {
                platform::alert(&message);
                app.handle().exit(1);
            }
            #[cfg(debug_assertions)]
            {
                let _ = show_packaged_app as fn(&tauri::App) -> Result<(), String>;
                let _ = platform::alert as fn(&str);
                show_window(app.handle());
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while running Docier")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                stop_server(app);
            }
        });
}

#[cfg(test)]
mod vault_tests {
    use super::migrate_vault;
    use std::fs;
    use std::path::PathBuf;

    fn fresh(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("docier-vault-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn old_vault(root: &PathBuf) -> PathBuf {
        let old = root.join("old");
        fs::create_dir_all(old.join("uploads/photos")).unwrap();
        fs::write(old.join("proforna.sqlite"), b"career").unwrap();
        fs::write(old.join("proforna.sqlite-wal"), b"recent").unwrap();
        fs::write(old.join("uploads/resume.pdf"), b"pdf").unwrap();
        fs::write(old.join("uploads/photos/me.png"), b"png").unwrap();
        old
    }

    #[test]
    fn copies_the_earlier_vault_with_its_uploads() {
        let root = fresh("copy");
        let old = old_vault(&root);
        let vault = root.join("Docier");
        fs::create_dir_all(&vault).unwrap();
        migrate_vault(&old, &vault).unwrap();
        assert_eq!(fs::read(vault.join("docier.sqlite")).unwrap(), b"career");
        assert_eq!(fs::read(vault.join("docier.sqlite-wal")).unwrap(), b"recent");
        assert_eq!(fs::read(vault.join("uploads/photos/me.png")).unwrap(), b"png");
        assert!(old.join("proforna.sqlite").is_file(), "the old vault is left alone");
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn a_copy_that_stops_partway_is_finished_on_the_next_launch() {
        let root = fresh("partial");
        let old = old_vault(&root);
        let vault = root.join("Docier");
        fs::create_dir_all(&vault).unwrap();
        // Something in the way of the uploads folder makes the copy fail.
        fs::write(vault.join("uploads"), b"in the way").unwrap();
        assert!(migrate_vault(&old, &vault).is_err());
        assert!(!vault.join("docier.sqlite").exists(), "an unfinished copy doesn't count as done");

        fs::remove_file(vault.join("uploads")).unwrap();
        migrate_vault(&old, &vault).unwrap();
        assert_eq!(fs::read(vault.join("docier.sqlite")).unwrap(), b"career");
        assert_eq!(fs::read(vault.join("uploads/resume.pdf")).unwrap(), b"pdf");
        let _ = fs::remove_dir_all(root);
    }
}

#[cfg(test)]
mod tests {
    use super::backup_arg;
    use std::path::PathBuf;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|arg| arg.to_string()).collect()
    }

    #[test]
    fn finds_the_backup_windows_opened_docier_with() {
        assert_eq!(
            backup_arg(args(&["Docier.exe", r"C:\Users\me\Downloads\docier-backup.docier"])),
            Some(PathBuf::from(r"C:\Users\me\Downloads\docier-backup.docier"))
        );
        assert_eq!(
            backup_arg(args(&["Docier.exe", r"D:\Career.DOCIER"])),
            Some(PathBuf::from(r"D:\Career.DOCIER"))
        );
    }

    #[test]
    fn ignores_everything_else() {
        assert_eq!(backup_arg(args(&["Docier.exe"])), None);
        assert_eq!(backup_arg(args(&["Docier.exe", r"C:\notes.zip"])), None);
        // The program's own path never counts, whatever it is called.
        assert_eq!(backup_arg(args(&[r"C:\odd\name.docier"])), None);
    }
}

#[cfg(test)]
mod permission_tests {
    /// The window's pages come from Docier's own server, which the desktop
    /// framework treats as a remote page: a command it isn't explicitly granted
    /// is refused without a word. So every command offered to the window must be
    /// declared in build.rs and granted in the window's capability.
    #[test]
    fn every_command_the_window_can_call_is_granted() {
        let lib = include_str!("lib.rs");
        let build = include_str!("../build.rs");
        let capability = include_str!("../capabilities/default.json");
        let start = lib.find("generate_handler![").expect("commands are registered") + "generate_handler![".len();
        let end = start + lib[start..].find(']').expect("command list ends");
        let commands: Vec<&str> = lib[start..end].split(',').map(str::trim).filter(|name| !name.is_empty()).collect();
        assert!(!commands.is_empty());
        for command in commands {
            assert!(build.contains(&format!("\"{command}\"")), "{command} is not declared in build.rs");
            let permission = format!("\"allow-{}\"", command.replace('_', "-"));
            assert!(capability.contains(&permission), "{command} is not granted in capabilities/default.json");
        }
    }
}
