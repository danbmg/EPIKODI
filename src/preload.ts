// Pont entre la page et le process principal : la page ne voit que `window.epikodi`, jamais ipcRenderer ni Node.
import { contextBridge, ipcRenderer } from 'electron';
import type { EpikodiApi } from './shared/api';

const api: EpikodiApi = {
  getVersion: () => ipcRenderer.invoke('app:version'),
  sources: {
    list: () => ipcRenderer.invoke('sources:list'),
    add: () => ipcRenderer.invoke('sources:add'),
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
};

contextBridge.exposeInMainWorld('epikodi', api);
