// Pont entre la page et le process principal : la page ne voit que `window.epikodi`, jamais ipcRenderer ni Node.
import { contextBridge, ipcRenderer } from 'electron';
import type { EpikodiApi } from './shared/api';

const api: EpikodiApi = {
  getVersion: () => ipcRenderer.invoke('app:version'),
};

contextBridge.exposeInMainWorld('epikodi', api);
