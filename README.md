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
2. After each scan, metadata is read in the background with **ffprobe** (duration, codecs and resolution
   for videos; title, artist, album and duration for music) and a thumbnail is generated for each video
   with **ffmpeg**. A corrupted file is marked as unreadable and never stops the scan.
3. **Videos** shows a grid of thumbnails with title and duration; **Music** shows a list with title,
   artist, album and duration. The search bar filters by title (case and accents ignored) and items can
   be sorted by name, date added or duration, in both directions.
4. **Rescan** a source to pick up new files and drop deleted ones. **Remove** takes a source out of the
   library without touching the files on disk.

The library is stored in a SQLite database (`library.db`) in the Electron user data folder
(`~/.config/EpiKodi` on Linux), so it survives restarts. Video thumbnails are cached in `thumbnails/`
in the same folder. FFmpeg and ffprobe come from the `ffmpeg-static` / `ffprobe-static` packages:
nothing to install on the system.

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
    metadata.ts   ffprobe output parsing, ffmpeg thumbnails
    indexer.ts    Background metadata + thumbnail extraction
    protocol.ts   `epikodi://` protocol: serves thumbnails (and media) to the page by id
    ipc.ts        IPC handlers called by the preload
  preload.ts  Secure bridge: exposes `window.epikodi` to the page
  renderer/   User interface (TypeScript, no framework)
    sections/     One module per sidebar section
    library/      Search / sort logic and the shared library view
    ui/           DOM helpers, icons, navigation, dialogs
  shared/     Types shared by main and renderer
tests/
  unit/       Unit tests (Vitest)
  fixtures/   Sample media generated with ffmpeg for the tests
  e2e/        End-to-end tests driving the real app with Playwright
```

## Security

The page runs with `contextIsolation` on, `nodeIntegration` off and the sandbox enabled.
It has no access to Node: it can only call the functions the preload exposes on `window.epikodi`,
which forward to IPC handlers in the main process.
