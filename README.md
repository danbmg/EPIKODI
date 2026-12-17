# EpiKodi

Desktop media center to play and organize videos, music and podcasts, inspired by Kodi.
Built with Electron, TypeScript and Vite.

## Requirements

- Node.js 20 or later and npm
- Linux, macOS or Windows

## Install and run

```bash
npm install
npm start
```

`npm start` builds the app and opens the main window. DevTools: `F12` or `Ctrl+Shift+I`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm start` | Runs the app in development mode |
| `npm run typecheck` | Type-checks the project (TypeScript strict mode) |
| `npm run lint` | Lints the code with ESLint |
| `npm run test:e2e` | Builds the app and runs the end-to-end tests on the real window (headless) |
| `npm run check` | Typecheck + lint + all tests |
| `npm run package` / `npm run make` | Packages the app / builds installers |

## Project layout

```
src/
  main/       Electron main process (window, IPC handlers)
  preload.ts  Secure bridge: exposes `window.epikodi` to the page
  renderer/   User interface (TypeScript, no framework)
  shared/     Types shared by main and renderer
tests/
  e2e/        End-to-end tests driving the real app with Playwright
```

## Security

The page runs with `contextIsolation` on, `nodeIntegration` off and the sandbox enabled.
It has no access to Node: it can only call the functions the preload exposes on `window.epikodi`,
which forward to IPC handlers in the main process.
