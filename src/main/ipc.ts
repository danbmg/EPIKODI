import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import fs from 'node:fs/promises';
import { UserError } from './errors';
import type { MediaLibrary } from './library';
import type { PlaylistStore } from './playlists';
import type { PodcastService } from './podcasts';
import { cleanTypedPath, type SourceManager } from './sources';
import type { StreamStore } from './streams';
import type { SettingsStore } from './settings';
import type { MovieInfoService } from './tmdb';
import type { PluginManager } from './plugins';
import type { ThemeStore } from './themes';
import type { MediaKind, Result } from '../shared/media';

export interface Services {
  library: MediaLibrary;
  sources: SourceManager;
  playlists: PlaylistStore;
  podcasts: PodcastService;
  streams: StreamStore;
  settings: SettingsStore;
  movies: MovieInfoService;
  plugins: PluginManager;
  // Attendu avant de lister les plugins : la sidebar s'affiche d'emblée avec leurs sections.
  pluginsReady: Promise<void>;
  userPluginsDir: string;
  themes: ThemeStore;
  userThemesDir: string;
}

// Transforme une exception en résultat lisible par la page (les erreurs inattendues sont journalisées).
async function toResult<T>(action: () => T | Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await action() };
  } catch (error) {
    if (error instanceof UserError) return { ok: false, error: error.message };
    console.error(error);
    return { ok: false, error: `Unexpected error: ${error instanceof Error ? error.message : String(error)}` };
  }
}

// La page est non fiable : on vérifie le type des arguments reçus.
function assertId(value: unknown): number {
  if (!Number.isInteger(value)) throw new TypeError('Invalid id');
  return value as number;
}

function assertPosition(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new TypeError('Invalid position');
  return value;
}

function assertIndex(value: unknown): number {
  if (!Number.isInteger(value) || (value as number) < 0) throw new TypeError('Invalid index');
  return value as number;
}

function assertIds(value: unknown): number[] {
  if (!Array.isArray(value)) throw new TypeError('Invalid id list');
  return value.map(assertId);
}

function assertKind(value: unknown): MediaKind {
  if (value !== 'video' && value !== 'audio') throw new TypeError('Invalid media kind');
  return value;
}

// Prévient toutes les fenêtres que la bibliothèque a changé.
export function notifyLibraryChanged(): void {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send('library:changed');
}

// Prévient toutes les fenêtres que la liste des plugins (ou leurs sections) a changé.
export function notifyPluginsChanged(): void {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send('plugins:changed');
}

// Déclare les handlers IPC appelés par le preload.
export function registerIpcHandlers(services: Services): void {
  const { library, sources, playlists, podcasts, streams, settings, movies, plugins } = services;
  ipcMain.handle('app:version', () => app.getVersion());

  ipcMain.handle('sources:list', () => library.listSources());
  ipcMain.handle('sources:add', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const options = { title: 'Add a media folder', properties: ['openDirectory' as const] };
    const choice = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
    if (choice.canceled || choice.filePaths.length === 0) return { ok: true, value: null };
    return toResult(() => sources.add(choice.filePaths[0]));
  });
  ipcMain.handle('sources:add-path', (_event, folder: unknown) => toResult(() => sources.add(cleanTypedPath(folder))));
  ipcMain.handle('sources:remove', (_event, id: unknown) => toResult(() => sources.remove(assertId(id))));
  ipcMain.handle('sources:rescan', (_event, id: unknown) => toResult(() => sources.rescan(assertId(id))));

  ipcMain.handle('library:list', (_event, kind: unknown) => library.listMedia(assertKind(kind)));
  ipcMain.handle('library:get', (_event, id: unknown) => library.getMedia(assertId(id)) ?? null);
  ipcMain.handle('library:exists', async (_event, id: unknown) => {
    const item = library.getMedia(assertId(id));
    return item ? fs.access(item.path).then(() => true, () => false) : false;
  });
  ipcMain.handle('library:save-position', (_event, id: unknown, position: unknown) =>
    library.savePosition(assertId(id), assertPosition(position)),
  );

  ipcMain.handle('movies:cached', (_event, id: unknown) => movies.cached(assertId(id)));
  ipcMain.handle('movies:lookup', (_event, id: unknown, query: unknown) =>
    toResult(() => movies.lookup(assertId(id), typeof query === 'string' ? query : undefined)),
  );
  ipcMain.handle('settings:get', () => settings.all());
  ipcMain.handle('settings:update', (_event, changes: unknown) => toResult(() => settings.update(changes)));

  ipcMain.handle('plugins:list', async () => {
    await services.pluginsReady;
    return plugins.list();
  });
  ipcMain.handle('plugins:items', (_event, key: unknown) => {
    if (typeof key !== 'string') throw new TypeError('Invalid plugin section');
    return toResult(() => plugins.items(key));
  });
  ipcMain.handle('plugins:set-enabled', (_event, id: unknown, enabled: unknown) => {
    if (typeof id !== 'string') throw new TypeError('Invalid plugin id');
    return toResult(() => plugins.setEnabled(id, enabled === true));
  });
  // Ouvre (en le créant au besoin) le dossier où l'utilisateur dépose ses plugins.
  ipcMain.handle('plugins:open-folder', async () => {
    await fs.mkdir(services.userPluginsDir, { recursive: true });
    await shell.openPath(services.userPluginsDir);
  });

  ipcMain.handle('themes:list', () => services.themes.list());
  ipcMain.handle('themes:open-folder', async () => {
    await fs.mkdir(services.userThemesDir, { recursive: true });
    await shell.openPath(services.userThemesDir);
  });

  ipcMain.handle('playlists:list', () => playlists.list());
  ipcMain.handle('playlists:create', (_event, name: unknown) => toResult(() => playlists.create(name)));
  ipcMain.handle('playlists:rename', (_event, id: unknown, name: unknown) => toResult(() => playlists.rename(assertId(id), name)));
  ipcMain.handle('playlists:remove', (_event, id: unknown) => toResult(() => playlists.delete(assertId(id))));
  ipcMain.handle('playlists:entries', (_event, id: unknown) => toResult(() => playlists.entries(assertId(id))));
  ipcMain.handle('playlists:add', (_event, id: unknown, mediaIds: unknown) =>
    toResult(() => playlists.add(assertId(id), assertIds(mediaIds))),
  );
  ipcMain.handle('playlists:remove-entry', (_event, id: unknown, entryId: unknown) =>
    playlists.removeEntry(assertId(id), assertId(entryId)),
  );
  ipcMain.handle('playlists:move-entry', (_event, id: unknown, entryId: unknown, to: unknown) =>
    playlists.moveEntry(assertId(id), assertId(entryId), assertIndex(to)),
  );

  ipcMain.handle('streams:list', () => streams.list());
  ipcMain.handle('streams:open', (_event, url: unknown) => toResult(() => streams.open(url)));
  ipcMain.handle('streams:remove', (_event, id: unknown) => streams.remove(assertId(id)));

  ipcMain.handle('podcasts:list', () => podcasts.list());
  ipcMain.handle('podcasts:add', (_event, url: unknown) => toResult(() => podcasts.add(url)));
  ipcMain.handle('podcasts:remove', (_event, id: unknown) => toResult(() => podcasts.remove(assertId(id))));
  ipcMain.handle('podcasts:refresh', (_event, id: unknown) => toResult(() => podcasts.refresh(assertId(id))));
  ipcMain.handle('podcasts:episodes', (_event, id: unknown) => podcasts.episodes(assertId(id)));
  ipcMain.handle('podcasts:episode', (_event, id: unknown) => podcasts.episode(assertId(id)) ?? null);
  ipcMain.handle('podcasts:set-played', (_event, id: unknown, played: unknown) => podcasts.setPlayed(assertId(id), played === true));
  ipcMain.handle('podcasts:save-position', (_event, id: unknown, position: unknown) =>
    podcasts.savePosition(assertId(id), assertPosition(position)),
  );
}
