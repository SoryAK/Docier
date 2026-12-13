<p align="center">
  <img src="docs/assets/banner.png" alt="Docier: work things from many trades around the Docier name: a laptop, a multimeter, a briefcase, tools, cables, folders, a certificate, an ID badge, a stethoscope, and a coffee" width="100%">
</p>

# Docier

[![CI](https://img.shields.io/github/actions/workflow/status/SoryAK/Docier/ci.yml?branch=main&label=CI)](https://github.com/SoryAK/Docier/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![stars](https://img.shields.io/github/stars/SoryAK/Docier)](https://github.com/SoryAK/Docier/stargazers)

> **A private career operating system.**

Docier turns evidence from a person's work into career facts, plans, artifacts, and approved actions. The Career Vault stays on this machine. The occupant owns it and acts on it.

---

### What is a Career Operating System?

Docier is a local system of record for one career, built around four principles:

- **Evidence-backed career memory.** Evidence is immutable source material, such as a stored resume. Career Facts point at that evidence. A Worklog Entry is a dated capture that may become proposed facts.
- **Local vault, local models.** The Career Vault stays on this machine. An extract model is optional. Local servers such as Ollama and llama.cpp are preferred. A cloud model is an explicit grant that what you send may leave the machine.
- **Governed agency.** An agent proposes a Change Set. Those changes enter the vault when the occupant approves them.
- **Publications and MCP.** A Publication is an approved, redacted snapshot. A person reads the page. An agent, through MCP, reads that same snapshot. Revoke, expiry, and an access token apply to both. The Career Vault stays on the machine.

---

## Repository status

The previous codebase is kept locally as a backup, not in this tree.

We are looking for **contributors and collaborators**. See [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Architecture

One occupant on this machine. Docier is a desktop app; the career page you publish is the website ([ADR 0006](docs/adr/0006-docier-is-a-desktop-app.md)). In development it also runs in a browser at localhost.

- **Domain (`core/`):** Career memory and the rules that govern it.
- **API (`server/`):** HTTP server built with Hono.
- **Web (`web/`):** React and Vite.
- **Desktop (`web/src-tauri`):** The desktop window, at least 1024 × 640. It installs on Windows and Linux; testers follow [docs/install-windows.md](docs/install-windows.md).
- **Storage:** SQLite on disk.

First run moves through Profile, Model, Integrations, Resume, and Verify. Integrations shows only when an account can be connected, and Verify only when a model reads the resume. The model and the resume are optional. `GET /api/me` creates the `local` vault if needed.

---

## Minimum to run

- Node 22
- pnpm 10 (`corepack enable` then `corepack prepare pnpm@10.17.1 --activate`)

```bash
cp .env.example .env
pnpm install
pnpm test
pnpm dev
```

UI: [http://localhost:5173](http://localhost:5173). API: [http://localhost:3000/api/health](http://localhost:3000/api/health).

### Open it on your phone (development only)

The app is designed for a desktop window, so this is for trying something out, not for everyday use. Docier opens only on this computer. It has no login, so anyone who can reach it can read your career and download a backup. On a home network you trust, let other devices in with `WEB_HOST`:

```bash
WEB_HOST=0.0.0.0 pnpm dev
```

In PowerShell: `$env:WEB_HOST = "0.0.0.0"; pnpm dev`. Then open the Network address it prints. Close that terminal when you're done, so the setting doesn't carry over.

### Build the desktop installer

Building needs Rust (stable, from rustup) as well as Node and pnpm. On Windows it also needs the Visual Studio Build Tools with **Desktop development with C++**. On Linux it needs the WebKitGTK development files and the libraries the window links against; on Debian or Ubuntu:

```bash
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

```bash
pnpm package:app
```

On Windows this makes a per-user setup `.exe` in `web/src-tauri/target/release/bundle/nsis/`; on Linux, a `.deb` and an AppImage. The installed app keeps its vault in the system's data folder under `Docier` (`%APPDATA%\Docier` on Windows) and starts its own server on `127.0.0.1:47321`.

To see changes in the desktop window without building an installer, run `pnpm dev:app`. It opens the same window over `pnpm dev`, and what you save shows in it right away. It keeps its own vault in `data/`, and it runs under its own app id, so it opens beside an installed Docier instead of bringing that one forward. Build the installer when a set of changes is ready to try as testers will get it.

## Resources

Marks and icons: [docs/resources.md](docs/resources.md).

## License

[Apache-2.0](LICENSE) © 2026 SoryAK
