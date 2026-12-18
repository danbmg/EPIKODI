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
    settings.ts   User settings (TheMovieDB API key…)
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

The TheMovieDB API key is stored in the local database (never in the code) and is only sent to
TheMovieDB, by the main process. Posters are loaded from TheMovieDB's image server.
