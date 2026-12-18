import { _electron as electron, type ElectronApplication, type Page } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface LaunchedApp {
  app: ElectronApplication;
  page: Page;
  userData: string;
  close(): Promise<void>;
}

// Lance l'app buildée (.vite/build) sans fenêtre visible. Sans `userData`, le profil est jetable.
export async function launchApp(options: { userData?: string; env?: Record<string, string> } = {}): Promise<LaunchedApp> {
  const userData = options.userData ?? fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-e2e-'));
  const app = await electron.launch({
    // Sans écran, le décodage vidéo matériel échoue (H.264) : on force le décodage logiciel.
    args: ['--ozone-platform=headless', '--disable-accelerated-video-decode', '.'],
    cwd: path.resolve(__dirname, '../..'),
    env: { ...process.env, EPIKODI_USER_DATA: userData, ...options.env },
  });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return {
    app,
    page,
    userData,
    close: async () => {
      await app.close();
      if (!options.userData) fs.rmSync(userData, { recursive: true, force: true });
    },
  };
}

// Remplace le sélecteur de dossier natif : le prochain "Add folder" choisira `folder`.
export async function stubFolderPicker(app: ElectronApplication, folder: string): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [chosen] })) as typeof dialog.showOpenDialog;
  }, folder);
}

// Attend qu'une condition devienne vraie (utilisable hors d'un test, dans beforeAll).
export async function waitUntil(condition: () => Promise<boolean>, timeout = 20_000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for a condition');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
