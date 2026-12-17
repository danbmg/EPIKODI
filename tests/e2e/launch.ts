import { _electron as electron, type ElectronApplication, type Page } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface LaunchedApp {
  app: ElectronApplication;
  page: Page;
  close(): Promise<void>;
}

// Lance l'app buildée (.vite/build) sans fenêtre visible, avec un dossier de données jetable.
export async function launchApp(): Promise<LaunchedApp> {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-e2e-'));
  const app = await electron.launch({
    args: ['--ozone-platform=headless', '.'],
    cwd: path.resolve(__dirname, '../..'),
    env: { ...process.env, EPIKODI_USER_DATA: userData },
  });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return {
    app,
    page,
    close: async () => {
      await app.close();
      fs.rmSync(userData, { recursive: true, force: true });
    },
  };
}
