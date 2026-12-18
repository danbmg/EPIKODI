// Pont entre la page et le process principal : la page ne voit que `window.epikodi`, jamais ipcRenderer ni Node.
import { contextBridge, ipcRenderer } from 'electron';
import type { EpikodiApi } from './shared/api';

const api: EpikodiApi = {
  getVersion: () => ipcRenderer.invoke('app:version'),
  sources: {
    list: () => ipcRenderer.invoke('sources:list'),
    add: () => ipcRenderer.invoke('sources:add'),
    addPath: (path) => ipcRenderer.invoke('sources:add-path', path),
    remove: (id) => ipcRenderer.invoke('sources:remove', id),
    rescan: (id) => ipcRenderer.invoke('sources:rescan', id),
  },
  library: {
    list: (kind) => ipcRenderer.invoke('library:list', kind),
    get: (id) => ipcRenderer.invoke('library:get', id),
    exists: (id) => ipcRenderer.invoke('library:exists', id),
    savePosition: (id, seconds) => ipcRenderer.invoke('library:save-position', id, seconds),
    onChanged: (listener) => {
      const handler = (): void => listener();
      ipcRenderer.on('library:changed', handler);
      return () => ipcRenderer.removeListener('library:changed', handler);
    },
  },
  movies: {
    cached: (mediaId) => ipcRenderer.invoke('movies:cached', mediaId),
    lookup: (mediaId, query) => ipcRenderer.invoke('movies:lookup', mediaId, query),
  },
  plugins: {
    list: () => ipcRenderer.invoke('plugins:list'),
    items: (key) => ipcRenderer.invoke('plugins:items', key),
    setEnabled: (id, enabled) => ipcRenderer.invoke('plugins:set-enabled', id, enabled),
    openFolder: () => ipcRenderer.invoke('plugins:open-folder'),
    onChanged: (listener) => {
      const handler = (): void => listener();
      ipcRenderer.on('plugins:changed', handler);
      return () => ipcRenderer.removeListener('plugins:changed', handler);
    },
  },
  themes: {
    list: () => ipcRenderer.invoke('themes:list'),
    openFolder: () => ipcRenderer.invoke('themes:open-folder'),
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (changes) => ipcRenderer.invoke('settings:update', changes),
  },
  playlists: {
    list: () => ipcRenderer.invoke('playlists:list'),
    create: (name) => ipcRenderer.invoke('playlists:create', name),
    rename: (id, name) => ipcRenderer.invoke('playlists:rename', id, name),
    remove: (id) => ipcRenderer.invoke('playlists:remove', id),
    entries: (id) => ipcRenderer.invoke('playlists:entries', id),
    add: (id, mediaIds) => ipcRenderer.invoke('playlists:add', id, mediaIds),
    removeEntry: (id, entryId) => ipcRenderer.invoke('playlists:remove-entry', id, entryId),
    moveEntry: (id, entryId, to) => ipcRenderer.invoke('playlists:move-entry', id, entryId, to),
  },
  streams: {
    list: () => ipcRenderer.invoke('streams:list'),
    open: (url) => ipcRenderer.invoke('streams:open', url),
    remove: (id) => ipcRenderer.invoke('streams:remove', id),
  },
  podcasts: {
    list: () => ipcRenderer.invoke('podcasts:list'),
    add: (url) => ipcRenderer.invoke('podcasts:add', url),
    remove: (id) => ipcRenderer.invoke('podcasts:remove', id),
    refresh: (id) => ipcRenderer.invoke('podcasts:refresh', id),
    episodes: (podcastId) => ipcRenderer.invoke('podcasts:episodes', podcastId),
    episode: (id) => ipcRenderer.invoke('podcasts:episode', id),
    setPlayed: (episodeId, played) => ipcRenderer.invoke('podcasts:set-played', episodeId, played),
    savePosition: (episodeId, seconds) => ipcRenderer.invoke('podcasts:save-position', episodeId, seconds),
  },
};

contextBridge.exposeInMainWorld('epikodi', api);
