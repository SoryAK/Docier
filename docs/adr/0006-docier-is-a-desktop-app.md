# 0006 — Docier is a desktop app; the published page is the website

- **Status:** Accepted
- **Date:** 2026-12-09
- **Deciders:** Sory Kaba
- **Tags:** product, distribution, layout

## Context

[0002](0002-local-vault-and-publishing-relay.md) keeps the Career Vault on the
occupant's computer and puts only the published projection online. The app
itself was still being built as if it were a website too: it was checked at
phone width, it could be opened to the network for a phone (`WEB_HOST`), and
it was started from two terminals and opened in a browser tab.

Building for both cost time and caused bugs. Screens were fitted to widths no
desktop window has. A browser tab followed the computer's dark setting and
turned text white on white. Opening the app to a network put a career with no
login within reach of anyone on that network.

The desktop window already exists (`web/src-tauri`). It runs the same server
and screens, with the vault in the app's own data folder. The package is
built for Linux only.

## Decision

- Docier's private app is a desktop app. Testers install it and open it like
  any other program. Windows comes first, because that's where Docier is
  being used and tested; Linux stays; macOS comes later.
- The app is designed for a laptop or desktop window. The window can't be
  made smaller than 1024 × 640. New work doesn't add phone layouts to the
  app, and the audit no longer checks the app at phone width.
- The published career page on the relay is the website. It must work on
  phones, and it keeps being checked at phone width.
- The app has one look, the light one, whatever the computer is set to.
- Opening the app in a browser at localhost is for development. `WEB_HOST`
  stays a developer setting and isn't offered to testers.

## Consequences

- The desktop package has to build and run on Windows. Its startup code stops
  the server with Linux-only calls, and the package only makes Linux
  installers, so both need a Windows path. Building it needs Rust on the
  build machine.
- Testers need an installer and a short guide instead of `pnpm` commands.
- Phone layouts already in the app stay until they get in the way. They
  aren't maintained or audited.
- Using the private app from a phone becomes its own project, if it's ever
  wanted. It would need a login first.
