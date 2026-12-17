import { app, ipcMain } from 'electron';

// Déclare les handlers IPC appelés par le preload.
export function registerIpcHandlers(): void {
  ipcMain.handle('app:version', () => app.getVersion());
}
