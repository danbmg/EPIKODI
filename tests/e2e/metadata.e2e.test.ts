import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeSampleMedia } from '../fixtures/sampleMedia';
import { launchApp, stubFolderPicker, type LaunchedApp } from './launch';

describe('metadata extraction in the app', () => {
  let launched: LaunchedApp;
  let media: string;

  beforeAll(async () => {
    media = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-media-'));
    makeSampleMedia(media);
    launched = await launchApp();
  });

  afterAll(async () => {
    await launched?.close();
    fs.rmSync(media, { recursive: true, force: true });
  });

  it('reads metadata and creates thumbnails in the background after a scan', async () => {
    const { page, app } = launched;
    await page.click('.nav-item[title="Sources"]');
    await stubFolderPicker(app, media);
    await page.click('#add-source');
    await expect.poll(() => page.textContent('#sources-status')).toMatch(/4 added/);

    const listAll = () =>
      page.evaluate(async () => [...(await window.epikodi.library.list('video')), ...(await window.epikodi.library.list('audio'))]);
    await expect.poll(async () => (await listAll()).every((item) => item.metadataStatus !== 'pending'), { timeout: 20_000 }).toBe(true);

    const items = Object.fromEntries((await listAll()).map((item) => [path.basename(item.path), item]));
    expect(items['clip.mp4']).toMatchObject({ metadataStatus: 'done', videoCodec: 'h264', width: 320, height: 240 });
    expect(items['song.mp3']).toMatchObject({ metadataStatus: 'done', title: 'Test Song', artist: 'Test Artist', album: 'Test Album' });
    expect(items['corrupt.mp4'].metadataStatus).toBe('error');
    expect(items['clip.mp4'].thumbnail?.startsWith(path.join(launched.userData, 'thumbnails'))).toBe(true);
    expect(fs.existsSync(items['clip.mp4'].thumbnail!)).toBe(true);
  });
});
