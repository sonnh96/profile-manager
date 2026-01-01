# Local-Only Browser Profile Manager (Electron + SQLite)

This is an Electron-based desktop app that manages isolated Chromium browser profiles locally. Data is stored in SQLite, with per-profile user-data directories and no cloud dependencies.

## Quickstart
- Install dependencies: `npm install`
- Run in development: `npm run dev`
- Environment:
  - `BROWSER_BINARY` (optional) — path to a Chromium-based browser binary. Defaults to system Chrome (`/Applications/Google Chrome.app/...` on macOS, `google-chrome` elsewhere).
  - `APPDATA`/`HOME` determines where Electron keeps `app-data/` (see below).

## Data Layout
- Database: `app-data/db/app.sqlite`
- Profiles: `app-data/profiles/{profileId}/user-data`
- Logs (reserved): `app-data/logs/`

## Current Surface
- Profile CRUD stored in SQLite (name, description, tags, user-data-dir).
- Launch a profile session: spawns a Chromium process with `--user-data-dir` and `--remote-debugging-port`.
- Renderer: minimal HTML UI for creating/editing profiles and starting sessions.

## TODO / Next Steps
- Wire proxy records + fingerprint settings into the launch args.
- Add crash/exit logs under `app-data/logs/`.
- Add secure storage (Keytar + AES-GCM) for proxy credentials.
- Add UI for proxies, fingerprints, tags, and session status.
- Add tests (main-process unit tests + renderer component tests once a framework is chosen).
