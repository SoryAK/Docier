# AGENTS.md

Docier is personal career management, rebuilt from a small base. Do not
assume the old Next.js tree, Prisma schema, or prior ADRs are in this checkout.

Stack: `core/` (domain), `server/` (Hono), `web/` (Vite + React). SQLite on
disk. Install with **pnpm**, not npm. Management logic lives in `core/` — not
in routes or React screens.

Humans start at [README.md](README.md) and [CONTRIBUTING.md](CONTRIBUTING.md).
Decisions: [docs/adr/](docs/adr/). Merge gate: [docs/ci.md](docs/ci.md).
Audit rules (states, privacy, backup, memory): [docs/audit.md](docs/audit.md).
Releases: [docs/release.md](docs/release.md). Every release reviews the tour and the welcome card first.
Marks and icons: [docs/resources.md](docs/resources.md).
Governed agency (one Docier, Agent Runs as purposes): [docs/agent-authority.md](docs/agent-authority.md) — epic #49 is done.

Anything an occupant can add must also be readable, changeable, and removable. Create, read, update, and delete stay together. The fields used to add a record are the fields used to change it.

Do not name another product, project, or repository in a commit message or in documentation unless that mention was explicitly requested or approved.

A pull request changes at most 100 files, so the automated review can read all of it. Bigger work is split into pull requests that build on each other; nothing is dropped to fit. The review reads what people write by hand and what goes into the app, including config, CI workflows and tests. It skips the rest (the list is in `.coderabbit.yaml`): prototypes and mockups, which are never part of the app's build; design notes in `docs/superpowers/`; lockfiles; build output and generated files; test snapshots; images, fonts and other binary files; and third-party code copied in. When a pull request nears the limit, prototypes move into a pull request of their own first.

## Agent skills

### Issue tracker

GitHub Issues on SoryAK/Docier. See `docs/agents/issue-tracker.md`.

Before opening a pull request, search the open issues for ones the change touches
(`gh issue list --state open --search "<words from the change>"`). List each in the
PR's Issue section: `Closes #N` when the PR finishes it, `Part of #N` when it moves
it forward. Write "No issue" only after that search, and say what you searched for.

### Triage labels

Canonical labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `CONTEXT.md` at the root and `docs/adr/`. See `docs/agents/domain.md`.
