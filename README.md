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
5. Click a song, or the ▶ button of a video, to play it. The player bar has play/pause, a seek bar, volume, mute,
   previous/next (within the list you clicked in) and fullscreen for videos. Music moves on to the next
   track automatically. **Library** (top-left of the video) goes back to the library while it keeps
   playing; click the title in the player bar to show the video again.
6. The position in a video is saved: opening it again offers to resume where you stopped.
7. **Play queue**: the "…" button (or a right-click) on a video or a song offers **Play next**,
   **Add to queue** and **Add to playlist…**. The queue button of the player bar opens the queue: jump to
   an item, remove it or clear the queue. **Shuffle** and **Repeat** (off / all / one) sit next to the
   play button and are remembered.
8. **Playlists**: create, rename and delete playlists in the **Playlists** section, play them in order or
   shuffled, reorder or remove their items. They are saved in the database.
9. **Podcasts**: click **Add podcast** and paste the address of an RSS feed. Episodes are listed with their
   date and duration and are streamed from the internet. An episode played to the end is marked as played
   (or mark it by hand); **Refresh** fetches new episodes. The position in an episode is saved.
10. **Network**: a network share (SMB, NFS…) mounted on the computer is added like any folder, with
    **Add folder** or by typing its path with **Add network folder** (`/mnt/nas/movies`, `\\server\share`).
    It is tagged *Network*. A folder that is offline or does not answer within 5 seconds is shown as
    *Unreachable* with the reason; its media stay in the library and the app keeps working.
    **Open a stream** plays a video, an HLS live stream (`.m3u8`) or a web radio from its http(s) address;
    opened streams stay in the **Streams** list.
11. **Movie information**: click a video to open its page (file details, play button). With a
    [TheMovieDB](https://www.themoviedb.org/) API key saved in **Settings** (free account, *API* page of
    the account settings), the page shows the poster, synopsis, year, rating, runtime and genres. The
    movie is searched by its file name (`The.Matrix.1999.1080p.mkv` → "The Matrix", 1999); **Wrong movie?**
    searches with another title. Results are kept in the database, so a movie is looked up only once.
12. **Plugins**: plugins add sections to the sidebar and sources to the **Sources** page. EpiKodi ships
    with **SomaFM Radio**, which adds a **Radio** section with the SomaFM internet radios. Plugins are
    listed in **Settings**, where each one can be turned off and on; a plugin that crashes is turned off
    with its error, and the rest of the app keeps working. See [Plugins](#plugins) to write one.
13. **Themes**: **Settings → Appearance** switches between the **Dark** and **Light** themes, and any
    theme added to the themes folder. The theme changes at once and is remembered. See [Themes](#themes).

Keyboard shortcuts while something is playing: `Space` play/pause, `←` / `→` seek 10 s, `F` fullscreen,
`M` mute.

### Supported formats

Playback uses Chromium's media stack: MP4 / M4V / MOV (H.264, AAC), WebM (VP8, VP9, AV1, Opus),
Matroska (H.264, VP9, AV1), MP3, AAC / M4A, FLAC, Ogg / Opus and WAV. HEVC plays only when the
graphics card can decode it. Formats Chromium cannot read (AVI with MPEG-4 Part 2, WMV…) and corrupted
or deleted files show a clear error message instead of a blank player.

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
    playlists.ts  Playlists and their items
    rss.ts        RSS feed parsing (podcasts)
    podcasts.ts   Podcast subscriptions and episodes
    streams.ts    Streams opened by URL (HTTP, HLS, web radios)
    tmdb.ts       Movie information from TheMovieDB (file name parsing, lookup, cache)
    settings.ts   User settings (TheMovieDB API key, disabled plugins, theme)
    plugins.ts    Plugin loading (manifest, activate, timeouts) and crash isolation
    themes.ts     Theme files: reading and keeping only CSS variables
    metadata.ts   ffprobe output parsing, ffmpeg thumbnails
    indexer.ts    Background metadata + thumbnail extraction
    protocol.ts   `epikodi://` protocol: streams media and thumbnails to the page by id
    fileResponse.ts  File streaming with HTTP byte ranges (needed to seek in videos)
    ipc.ts        IPC handlers called by the preload
  preload.ts  Secure bridge: exposes `window.epikodi` to the page
  renderer/   User interface (TypeScript, no framework)
    sections/     One module per sidebar section
    library/      Search / sort logic and the shared library view
    player/       Media player (single <video> element), play queue and queue panel
    plugins/      Sections and source lists added by plugins
    ui/           DOM helpers, icons, navigation, dialogs
  shared/     Types shared by main and renderer
plugins/      Plugins shipped with the app (SomaFM Radio)
themes/       Themes shipped with the app (Dark, Light)
tests/
  unit/       Unit tests (Vitest)
  fixtures/   Sample media generated with ffmpeg for the tests
  e2e/        End-to-end tests driving the real app with Playwright
```

## Plugins

A plugin is a folder with a `manifest.json` and a CommonJS file. EpiKodi loads the plugins shipped
with the app (`plugins/` in this repository) and the ones in the user's plugins folder
(**Settings → Plugins → Open plugins folder**, i.e. `<user data>/plugins`). Restart the app after
adding a plugin.

```
my-plugin/
  manifest.json
  index.js
```

```json
{
  "id": "my-plugin",
  "name": "My Plugin",
  "version": "1.0.0",
  "description": "What it adds, shown in Settings.",
  "main": "index.js",
  "apiVersion": 1
}
```

`id` is made of lowercase letters, digits and dashes. `main` defaults to `index.js` and must stay inside
the folder. The main file exports `activate(api)`, and optionally `deactivate()` (called when the plugin
is turned off):

```js
exports.activate = (api) => {
  api.registerSection({
    id: 'stations',          // unique within the plugin
    title: 'My radios',      // label in the sidebar
    icon: 'radio',           // plugin, radio, music, videos, podcasts, network, link or playlist
    load: async () => [      // called each time the section is opened or refreshed
      { id: 'jazz', title: 'Jazz FM', subtitle: 'Jazz', url: 'https://example.com/jazz.mp3', live: true },
    ],
  });
  api.registerSource({ id: 'archive', title: 'My archive', load: () => [/* items */] });
};
```

| API | Description |
|---|---|
| `api.registerSection({ id, title, icon?, load })` | Adds a sidebar section (before Sources) listing the items returned by `load()` |
| `api.registerSource({ id, title, load })` | Adds a source to the **Sources** page; its items load when it is opened |
| `api.fetch(url, init?)` | `fetch` through Chromium's network stack (same proxy and User-Agent as the player) |
| `api.log(...args)` | Logs to the console with the plugin id |
| `api.plugin` | `{ id, name, version, dir }` of the plugin |
| `api.apiVersion` | Version of the plugin API (`1`) |

An item is `{ title, url, id?, subtitle?, description?, kind?: 'audio' | 'video', artwork?, live? }`.
`url` and `artwork` must be `http(s)` addresses; other items are skipped. `load()` may return a promise.

Rules: `activate` must finish within 5 seconds and `load` within 15 seconds. If `activate` throws, or if
the plugin's code later throws an error nobody catches, the plugin is turned off and its error is shown
in Settings. An error in `load()` is shown in the section (with a **Refresh** button) and the plugin
stays on. Turning a plugin off and on again reloads its code.

Plugins run in the main process with the same rights as the app: only install plugins you trust.
The example in [plugins/somafm-radio](plugins/somafm-radio/index.js) is a good starting point.

## Themes

A theme is a `.css` file of CSS variables. The built-in ones are in [themes/](themes/); custom themes
go in the user's themes folder (**Settings → Appearance → Open themes folder**, i.e. `<user data>/themes`).
The file name is the theme id (`ocean-blue.css`), and an optional `/* name: Ocean Blue */` comment gives
its display name. New files show up the next time Settings is opened, without restarting.

```css
/* name: Ocean Blue */
:root {
  color-scheme: dark;     /* light or dark: native controls and scrollbars */
  --bg: #001f3f;          /* window background */
  --surface: #06294d;     /* cards, sidebar, player bar */
  --surface-2: #0b345e;   /* inputs, buttons */
  --surface-3: #12406f;   /* hovered buttons */
  --border: #1d4b7a;
  --text: #e6f1ff;
  --muted: #8fb0d3;       /* secondary text */
  --accent: #39cccc;      /* primary buttons, selection, progress */
  --accent-strong: #5fe0e0;
  --on-accent: #001f3f;   /* text on accent-colored buttons */
  --rating: #ffd166;
  --danger: #ff6b6b;
}
```

Only `--variable: value` declarations and `color-scheme` are read; everything else (selectors, `url()`,
`@import`…) is ignored, so a theme can change colors but cannot run code or load files. Variables a
theme leaves out keep their dark default.

## Security

The page runs with `contextIsolation` on, `nodeIntegration` off and the sandbox enabled.
It has no access to Node: it can only call the functions the preload exposes on `window.epikodi`,
which forward to IPC handlers in the main process.

The TheMovieDB API key is stored in the local database (never in the code) and is only sent to
TheMovieDB, by the main process. Posters are loaded from TheMovieDB's image server.
