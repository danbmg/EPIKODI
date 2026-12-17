# EpiKodi

Desktop media center to play and organize videos, music and podcasts, inspired by Kodi.
Built with Electron, TypeScript and Vite.

## Requirements

- Node.js 20 or later and npm
- Linux, macOS or Windows
- A C++ toolchain only if no prebuilt `better-sqlite3` binary exists for your platform

## Install and run

```bash
npm install
npm start
```

`npm start` builds the app and opens the main window. DevTools: `F12` or `Ctrl+Shift+I`.

`npm install` also rebuilds the native SQLite module for Electron (`postinstall`).

## Using the app

1. Open **Sources** and click **Add folder**: the folder is scanned recursively and its video and audio
   files are added to the library (other files and hidden folders are ignored).
2. **Rescan** a source to pick up new files and drop deleted ones. **Remove** takes a source out of the
   library without touching the files on disk.

The library is stored in a SQLite database (`library.db`) in the Electron user data folder
(`~/.config/EpiKodi` on Linux), so it survives restarts.

## Scripts

| Command | What it does |
| --- | --- |
| `npm start` | Runs the app in development mode |
| `npm run typecheck` | Type-checks the project (TypeScript strict mode) |
| `npm run lint` | Lints the code with ESLint |
| `npm test` | Runs the unit tests (with Electron's Node, so the native SQLite module loads) |
| `npm run test:e2e` | Builds the app and runs the end-to-end tests on the real window (headless) |
| `npm run check` | Typecheck + lint + all tests |
| `npm run package` / `npm run make` | Packages the app / builds installers |

## Project layout

```
src/
  main/       Electron main process
    database.ts   SQLite connection and schema migrations
    library.ts    Queries on sources and media
    scanner.ts    Recursive folder scan
    sources.ts    Add / remove / rescan a source
    ipc.ts        IPC handlers called by the preload
  preload.ts  Secure bridge: exposes `window.epikodi` to the page
  renderer/   User interface (TypeScript, no framework)
  shared/     Types shared by main and renderer
tests/
  unit/       Unit tests (Vitest)
  e2e/        End-to-end tests driving the real app with Playwright
```

## Security

The page runs with `contextIsolation` on, `nodeIntegration` off and the sandbox enabled.
It has no access to Node: it can only call the functions the preload exposes on `window.epikodi`,
which forward to IPC handlers in the main process.
