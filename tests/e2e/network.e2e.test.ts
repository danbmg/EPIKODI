import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { makeHlsStream, makeSong, makeVideo } from '../fixtures/sampleMedia';
import { launchApp, type LaunchedApp } from './launch';
import { startServer, type TestServer } from './server';

describe('network sources and streams', () => {
  let launched: LaunchedApp;
  let server: TestServer;
  let media: string;
  let share: string;

  beforeAll(async () => {
    media = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-media-'));
    share = path.join(media, 'share'); // tient lieu de partage réseau monté
    fs.mkdirSync(share);
    makeVideo(path.join(share, 'Shared Movie.mp4'), 2, '160x120');
    server = await startServer();
    server.set('/clip.mp4', { file: makeVideo(path.join(media, 'clip.mp4'), 6, '320x240') });
    for (const file of makeHlsStream(path.join(media, 'hls'), 6)) server.set(`/hls/${path.basename(file)}`, { file });
    server.set('/radio', { file: makeSong(path.join(media, 'radio.mp3'), 6), headers: { 'icy-name': 'Test Radio' } });
    launched = await launchApp();
    await launched.page.click('.nav-item[title="Sources"]');
  }, 90_000);

  afterAll(async () => {
    await launched?.close();
    await server?.close();
    fs.rmSync(media, { recursive: true, force: true });
  });

  const status = () => launched.page.textContent('#sources-status');
  const player = () =>
    launched.page.evaluate(() => {
      const video = document.getElementById('media-element') as HTMLVideoElement;
      return {
        time: video.currentTime,
        width: video.videoWidth,
        title: document.getElementById('np-title')!.textContent,
        subtitle: document.getElementById('np-subtitle')!.textContent,
        stageVisible: !document.getElementById('video-stage')!.hidden,
      };
    });

  async function prompt(button: string, value: string): Promise<void> {
    if (await launched.page.locator('#video-stage').isVisible()) await launched.page.click('#stage-back');
    await launched.page.click(button);
    await launched.page.fill('dialog .text-input', value);
    await launched.page.click('dialog [data-choice="ok"]');
  }

  it('adds a mounted network folder by typing its path', async () => {
    await prompt('#add-network-source', 'movies');
    await expect.poll(status).toMatch(/Enter a full path/);
    await prompt('#add-network-source', 'smb://nas/movies');
    await expect.poll(status).toMatch(/must be mounted first/);

    await prompt('#add-network-source', share);
    await expect.poll(status).toBe('Scan done: 1 added, 0 updated, 0 removed (1 file).');
    expect(await launched.page.locator(`.source[data-path="${share}"] .source-meta`).textContent()).toMatch(/^1 video/);
  });

  it('shows an unreachable source without losing its media or blocking the app', async () => {
    const { page } = launched;
    const row = page.locator(`.source[data-path="${share}"]`);
    fs.renameSync(share, `${share}-offline`);
    await row.locator('[data-action="rescan"]').click();
    await expect.poll(status).toMatch(/^Folder not found/);
    expect(await row.getAttribute('class')).toContain('has-error');
    expect(await row.locator('.tag.error').textContent()).toBe('Unreachable');
    expect(await row.locator('.source-error').textContent()).toMatch(/^Folder not found/);

    await page.click('.nav-item[title="Videos"]');
    await expect.poll(() => page.locator('.media-card .media-title').allTextContents()).toEqual(['Shared Movie']);

    fs.renameSync(`${share}-offline`, share);
    await page.click('.nav-item[title="Sources"]');
    await row.locator('[data-action="rescan"]').click();
    await expect.poll(status).toMatch(/^Scan done/);
    expect(await row.getAttribute('class')).not.toContain('has-error');
  });

  it('plays a video stream from its address and keeps it in the list', async () => {
    await prompt('#open-stream', `${server.url}/clip.mp4`);
    await expect.poll(status).toBe('Playing “clip”.');
    await expect.poll(async () => (await player()).time, { timeout: 10_000 }).toBeGreaterThan(0.5);
    expect(await player()).toMatchObject({ title: 'clip', subtitle: new URL(server.url).host, width: 320, stageVisible: true });
    await launched.page.click('#stage-back');
    expect(await launched.page.locator('#stream-list .stream-title').allTextContents()).toEqual(['clip']);
  });

  it('plays an HLS stream', async () => {
    await prompt('#open-stream', `${server.url}/hls/index.m3u8`);
    await expect.poll(async () => (await player()).time, { timeout: 10_000 }).toBeGreaterThan(0.5);
    expect(await player()).toMatchObject({ title: new URL(server.url).hostname, width: 320, stageVisible: true });
  });

  it('plays a web radio as audio, named after the station', async () => {
    await prompt('#open-stream', `${server.url}/radio`);
    await expect.poll(async () => (await player()).time, { timeout: 10_000 }).toBeGreaterThan(0.5);
    expect(await player()).toMatchObject({ title: 'Test Radio', stageVisible: false });
    expect(await launched.page.locator('#stream-list .stream-title').allTextContents()).toEqual(['Test Radio', new URL(server.url).hostname, 'clip']);
  });

  it('explains why a stream cannot be opened, and removes streams from the list', async () => {
    const { page } = launched;
    await prompt('#open-stream', `${server.url}/missing.mp4`);
    await expect.poll(status).toBe('Could not open the stream: the server answered 404.');
    // Port libre puis refermé : la connexion sera refusée.
    const closed = net.createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const { port } = closed.address() as net.AddressInfo;
    await new Promise((resolve) => closed.close(resolve));
    await prompt('#open-stream', `http://127.0.0.1:${port}/live.m3u8`);
    await expect.poll(status).toBe('Could not open the stream: the connection was refused.');

    await page.click('#stream-list .stream:has-text("clip") [data-action="remove"]');
    await expect.poll(() => page.locator('#stream-list .stream-title').allTextContents()).toEqual(['Test Radio', new URL(server.url).hostname]);
  });
});
