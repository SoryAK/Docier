# Windows installer for the desktop app

**Why:** January testers install Docier like any program and give feedback on
Docier, not on setup. ADR 0006 made Docier a desktop app, Windows first.

**Goals:** `pnpm package:app` builds a Windows installer; installing it opens
Docier with its own vault in `%APPDATA%\Docier`; closing the window stops the
server; a short tester guide; a way to build installers for a release.

**Non-goals:** code signing (costs money; testers click past SmartScreen),
auto-update, macOS, migrating existing vaults (nobody has installed it yet).

**Anti-goals:** a server left running after the window closes; a console
window flashing up; a release made public without the owner's click.

## Approaches

- **Installer:** NSIS `.exe`, per user (chosen). No admin prompt, Start-menu
  shortcut, downloads WebView2 when missing. MSI needs admin rights and extra
  tooling and mainly helps company IT.
- **Builds:** a GitHub Actions job on Windows, run on a `v*` tag, attaching the
  installer to a draft release (chosen), plus local `pnpm package:app`.
  Local-only builds depend on one machine and are easy to forget to rebuild.

## Decided

- Rename now: the app id becomes `app.docier.desktop`; the vault is
  `%APPDATA%\Docier\docier.sqlite` with `uploads` beside it (Linux:
  `~/.local/share/Docier`).
- Shutdown: the app holds a pipe to the server's stdin. The server exits by
  itself when that pipe closes (`DOCIER_EXIT_ON_STDIN_CLOSE=1`). On Windows a
  job object kills the server if the app dies without closing it; on Linux the
  existing parent-death signal stays. No console window (`CREATE_NO_WINDOW`).
- Resources script: runs `pnpm` through the shell on Windows and copies Node as
  `node.exe` there.

## Left to the builder

Exact workflow steps, guide wording, crate rename details.
