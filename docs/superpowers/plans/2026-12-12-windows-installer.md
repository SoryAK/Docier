# Windows Installer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `pnpm package:app` builds a per-user NSIS installer that opens Docier with its vault in `%APPDATA%\Docier` and stops its server when the window closes.

**Architecture:** The desktop shell starts the bundled Node server with a stdin pipe; the server exits when that pipe closes. A Windows job object (Linux: parent-death signal) is the backstop. A tag-triggered Windows CI job attaches the installer to a draft release.

**Tech Stack:** Tauri 2 (Rust), `windows-sys`, Node 22 (`node:sqlite`), esbuild, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-12-windows-installer-design.md`

## Global Constraints

- App id `app.docier.desktop`; vault `<data dir>/Docier/docier.sqlite`, uploads `<data dir>/Docier/uploads`.
- NSIS, `installMode: "currentUser"`, WebView2 `downloadBootstrapper`.
- Server exits on stdin close only when `DOCIER_EXIT_ON_STDIN_CLOSE=1`.
- Release job creates a **draft** release only.
- No other product names in commits or docs.

## Review Focus

- Port 47321 already taken (second launch): the window should say so, not hang blank. Covered by the startup error dialog in Task 1.
- App killed from Task Manager: the server must not keep running. Job object in Task 1.
- `pnpm dev` / `pnpm start` without the env var: the server must not exit when stdin closes. Test in Task 2.
- Building on Linux still works (`deb`, `appimage`). `cfg(unix)` path in Task 1.
- Install path with spaces (`C:\Users\First Last\...`): spawn passes paths as arguments, never through a shell.

---

### Task 1: Desktop shell runs on Windows

**Files:** Modify `web/src-tauri/src/lib.rs`, `web/src-tauri/src/main.rs`, `web/src-tauri/Cargo.toml`, `web/src-tauri/tauri.conf.json`, `web/src-tauri/tauri.package.json`

- [ ] Rename crate to `docier` / lib `docier_lib`; identifier `app.docier.desktop`.
- [ ] `libc` only under `cfg(target_os = "linux")`; `windows-sys` (features `Win32_Foundation`, `Win32_System_JobObjects`, `Win32_System_Threading`) under `cfg(windows)`.
- [ ] Spawn with `stdin(Stdio::piped())`, env `DOCIER_EXIT_ON_STDIN_CLOSE=1`; Windows: `creation_flags(CREATE_NO_WINDOW)` and assign the child to a job with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, kept alive in app state.
- [ ] `stop_server`: drop stdin, wait up to 3 s, then kill.
- [ ] Startup failure shows a message instead of a blank window.
- [ ] Package targets: `deb`, `appimage`, `nsis`.

### Task 2: Server exits when the app's pipe closes

**Files:** Create `server/stdin-exit.ts`, `server/stdin-exit.test.ts`; modify `server/index.ts`

- [ ] Test `exitWhenStdinCloses(stdin: Readable, env, exit: () => void): boolean` — returns false and never calls `exit` without the env var; calls `exit` once on `end` with it.
- [ ] Implement; wire in `server/index.ts` with an exit that closes the server and the database.

### Task 3: Resources script on Windows

**Files:** Modify `scripts/prepare-desktop-resources.mjs`, `tauri.conf.json` resources

- [ ] `pnpm` via `shell: true` on Windows; Node copied as `node.exe` on Windows; resources list both names; shell looks for `node.exe` on Windows.

### Task 4: Release job and guide

**Files:** Create `.github/workflows/desktop-release.yml`, `docs/install-windows.md`; modify `README.md`, `docs/release.md`, `docs/adr/0006-docier-is-a-desktop-app.md`

- [ ] On `v*` tag: windows-latest, pnpm, Node 22, Rust, `pnpm package:app`, upload the NSIS `.exe` to a draft release.
- [ ] Guide: download, SmartScreen, where the vault lives, uninstall.

### Task 5: Verify on this computer (needs Rust + Build Tools)

- [ ] `pnpm package:app` produces `web/src-tauri/target/release/bundle/nsis/Docier_0.0.1_x64-setup.exe`.
- [ ] Install, open, check `%APPDATA%\Docier\docier.sqlite` exists, close, check no `node.exe` from the install folder is running.
