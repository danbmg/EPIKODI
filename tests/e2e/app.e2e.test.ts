import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp, type LaunchedApp } from './launch';

describe('application window', () => {
  let launched: LaunchedApp;

  beforeAll(async () => {
    launched = await launchApp();
  });

  afterAll(async () => {
    await launched?.close();
  });

  it('opens a window whose title comes from the main process over IPC', async () => {
    await expect.poll(() => launched.page.title()).toMatch(/^EpiKodi \d+\.\d+\.\d+$/);
  });

  it('does not expose Node to the page', async () => {
    const globals = await launched.page.evaluate(() => ({
      require: typeof (window as unknown as { require?: unknown }).require,
      process: typeof (window as unknown as { process?: unknown }).process,
      api: typeof window.epikodi,
    }));
    expect(globals).toEqual({ require: 'undefined', process: 'undefined', api: 'object' });
  });

  it('runs the page with context isolation and without node integration', async () => {
    const prefs = await launched.app.evaluate(({ BrowserWindow }) => {
      const [win] = BrowserWindow.getAllWindows();
      // Méthode présente à l'exécution mais absente des types d'Electron.
      const contents = win.webContents as unknown as {
        getLastWebPreferences(): { contextIsolation?: boolean; nodeIntegration?: boolean } | null;
      };
      const p = contents.getLastWebPreferences();
      return { contextIsolation: p?.contextIsolation, nodeIntegration: p?.nodeIntegration };
    });
    expect(prefs).toEqual({ contextIsolation: true, nodeIntegration: false });
  });
});
