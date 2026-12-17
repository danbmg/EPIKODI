import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchApp, stubFolderPicker, type LaunchedApp } from './launch';

function makeMediaFolder(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-media-'));
  for (const file of ['movies/a.mp4', 'movies/b.mkv', 'music/c.mp3', 'music/cover.jpg']) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), 'x');
  }
  return root;
}

describe('sources', () => {
  let launched: LaunchedApp;
  let media: string;
  let userData: string;

  beforeAll(async () => {
    media = makeMediaFolder();
    userData = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-e2e-'));
    launched = await launchApp({ userData });
  });

  afterAll(async () => {
    await launched?.close();
    fs.rmSync(media, { recursive: true, force: true });
    fs.rmSync(userData, { recursive: true, force: true });
  });

  const sourceRow = () => launched.page.locator(`.source[data-path="${media}"]`);

  it('adds a folder from the Sources section and scans it', async () => {
    const { page, app } = launched;
    await page.click('.nav-item[title="Sources"]');
    await stubFolderPicker(app, media);
    await page.click('#add-source');

    await expect.poll(() => page.textContent('#sources-status')).toMatch(/3 added/);
    expect(await sourceRow().locator('.source-meta').textContent()).toMatch(/^2 videos · 1 audio file/);
  });

  it('rescans a folder: new files are added, deleted files removed', async () => {
    const { page } = launched;
    fs.writeFileSync(path.join(media, 'movies/new.webm'), 'x');
    fs.rmSync(path.join(media, 'music/c.mp3'));

    await sourceRow().locator('[data-action="rescan"]').click();

    await expect.poll(() => page.textContent('#sources-status')).toMatch(/1 added, 0 updated, 1 removed/);
    expect(await sourceRow().locator('.source-meta').textContent()).toMatch(/^3 videos · 0 audio files/);
  });

  it('shows an error when the folder is already a source', async () => {
    const { page, app } = launched;
    await stubFolderPicker(app, path.join(media, 'movies'));
    await page.click('#add-source');

    await expect.poll(() => page.textContent('#sources-status')).toMatch(/already included/);
    expect(await page.locator('#sources-status').getAttribute('class')).toContain('error');
    expect(await page.locator('.source').count()).toBe(1);
  });

  it('keeps sources after an app restart', async () => {
    await launched.close();
    launched = await launchApp({ userData });
    await launched.page.click('.nav-item[title="Sources"]');

    await expect.poll(() => sourceRow().count()).toBe(1);
    expect(await sourceRow().locator('.source-meta').textContent()).toMatch(/^3 videos/);
  });

  it('removes a folder after confirmation', async () => {
    const { page } = launched;
    await sourceRow().locator('[data-action="remove"]').click();
    await page.click('dialog [data-choice="true"]');

    await expect.poll(() => page.locator('.source').count()).toBe(0);
    expect(await page.textContent('#source-list')).toMatch(/No folders yet/);
  });
});
