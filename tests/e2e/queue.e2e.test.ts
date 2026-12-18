import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeSong } from '../fixtures/sampleMedia';
import { launchApp, stubFolderPicker, waitUntil, type LaunchedApp } from './launch';

describe('play queue and playlists', () => {
  let launched: LaunchedApp;
  let media: string;
  let userData: string;

  async function open(app: LaunchedApp): Promise<void> {
    launched = app;
  }

  beforeAll(async () => {
    media = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-media-'));
    for (const name of ['A', 'B', 'C', 'D']) makeSong(path.join(media, `${name}.mp3`), 2, { title: `Song ${name}`, artist: 'The Band' });
    userData = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-e2e-'));
    await open(await launchApp({ userData }));
    const { page, app } = launched;
    await page.click('.nav-item[title="Sources"]');
    await stubFolderPicker(app, media);
    await page.click('#add-source');
    await waitUntil(async () => /4 added/.test((await page.textContent('#sources-status')) ?? ''));
    await waitUntil(async () => (await page.evaluate(() => window.epikodi.library.list('audio'))).every((s) => s.metadataStatus === 'done'));
    await page.click('.nav-item[title="Music"]');
  }, 90_000);

  afterAll(async () => {
    await launched?.close();
    fs.rmSync(media, { recursive: true, force: true });
    fs.rmSync(userData, { recursive: true, force: true });
  });

  const nowPlaying = () => launched.page.textContent('#np-title');
  const upNext = () => launched.page.locator('#queue-list .queue-item-title').allTextContents();
  const time = () => launched.page.evaluate(() => (document.getElementById('media-element') as HTMLVideoElement).currentTime);

  async function menuAction(title: string, action: string): Promise<void> {
    const { page } = launched;
    await page.locator('.track', { hasText: title }).hover();
    await page.locator('.track', { hasText: title }).locator('.more-button').click();
    await page.click(`.menu-item:has-text("${action}")`);
  }

  async function setRepeat(mode: 'off' | 'all' | 'one'): Promise<void> {
    for (let i = 0; i < 3 && (await launched.page.getAttribute('#btn-repeat', 'data-mode')) !== mode; i++) {
      await launched.page.click('#btn-repeat');
    }
    expect(await launched.page.getAttribute('#btn-repeat', 'data-mode')).toBe(mode);
  }

  it('adds songs to the queue from their menu and plays them in order', async () => {
    const { page } = launched;
    await menuAction('Song C', 'Add to queue'); // rien ne jouait : la lecture démarre
    await expect.poll(nowPlaying).toBe('Song C');
    await menuAction('Song A', 'Add to queue');
    await menuAction('Song B', 'Play next');
    await expect.poll(() => page.locator('.toast').last().textContent()).toBe('“Song B” will play next.');

    await page.click('#btn-queue');
    expect(await page.textContent('#queue-now .queue-item-title')).toBe('Song C');
    expect(await upNext()).toEqual(['Song B', 'Song A']);

    await page.locator('#queue-list .queue-item', { hasText: 'Song A' }).hover();
    await page.locator('#queue-list .queue-item', { hasText: 'Song A' }).locator('.queue-remove').click();
    expect(await upNext()).toEqual(['Song B']);

    await expect.poll(nowPlaying, { timeout: 10_000 }).toBe('Song B');
    expect(await page.textContent('#queue-list')).toBe('Nothing else in the queue.');
    await page.click('#btn-queue');
  });

  it('jumps to a song of the queue and clears it', async () => {
    const { page } = launched;
    await page.click('.track[data-id] >> text=Song A');
    await page.click('#btn-queue');
    expect(await upNext()).toEqual(['Song B', 'Song C', 'Song D']);
    await page.click('#queue-list .queue-item:has-text("Song C")');
    await expect.poll(nowPlaying).toBe('Song C');
    expect(await upNext()).toEqual(['Song D']);
    await page.click('#queue-clear');
    expect(await page.textContent('#queue-list')).toBe('Nothing else in the queue.');
    await page.click('#btn-queue');
  });

  it('repeats one song, then the whole queue', async () => {
    const { page } = launched;
    await setRepeat('one');
    await page.click('.track[data-id] >> text=Song D');
    await expect.poll(time, { timeout: 10_000 }).toBeGreaterThan(1.5);
    await expect.poll(time, { timeout: 10_000 }).toBeLessThan(1); // recommence
    expect(await nowPlaying()).toBe('Song D');

    await setRepeat('all');
    // Song D est la dernière de la liste : la répétition repart au début.
    await expect.poll(nowPlaying, { timeout: 10_000 }).toBe('Song A');
    await setRepeat('off');
    await page.click('#btn-play');
  });

  it('shuffles the queue and keeps the current song first', async () => {
    const { page } = launched;
    await page.click('.track[data-id] >> text=Song A');
    await page.click('#btn-shuffle');
    expect(await page.getAttribute('#btn-shuffle', 'aria-pressed')).toBe('true');
    await page.click('#btn-queue');
    expect([...(await upNext())].sort()).toEqual(['Song B', 'Song C', 'Song D']);
    expect(await page.textContent('#queue-now .queue-item-title')).toBe('Song A');

    await page.click('#btn-shuffle');
    expect(await page.getAttribute('#btn-shuffle', 'aria-pressed')).toBe('false');
    expect(await upNext()).toEqual(['Song B', 'Song C', 'Song D']);
    await page.click('#btn-queue');
    await page.click('#btn-play');
  });

  it('creates a playlist, fills it, renames it and plays it', async () => {
    const { page } = launched;
    await page.click('.nav-item[title="Playlists"]');
    await expect.poll(() => page.textContent('#content .empty-state')).toMatch(/No playlists yet/);
    await page.click('#new-playlist');
    await page.fill('dialog .text-input', 'Road trip');
    await page.click('dialog [data-choice="ok"]');
    await expect.poll(() => page.textContent('#content h1')).toBe('Road trip');

    await page.click('.nav-item[title="Music"]');
    for (const song of ['Song B', 'Song A']) {
      await menuAction(song, 'Add to playlist');
      await page.click('.playlist-choice:has-text("Road trip")');
      await expect.poll(() => page.locator('.toast').last().textContent()).toBe(`Added “${song}” to “Road trip”.`);
    }

    await page.click('.nav-item[title="Playlists"]'); // la playlist ouverte est conservée
    await expect.poll(() => page.locator('#playlist-entries .track-title').allTextContents()).toEqual(['Song B', 'Song A']);
    expect(await page.textContent('#playlist-meta')).toBe('2 items · 0:04');

    await page.click('#playlist-rename');
    await page.fill('dialog .text-input', 'Summer mix');
    await page.click('dialog [data-choice="ok"]');
    await expect.poll(() => page.textContent('#content h1')).toBe('Summer mix');

    await page.click('#playlist-play');
    await expect.poll(nowPlaying).toBe('Song B');
    await expect.poll(nowPlaying, { timeout: 10_000 }).toBe('Song A');
  });

  it('keeps playlists after a restart and deletes them', async () => {
    await launched.app.close();
    await open(await launchApp({ userData }));
    const { page } = launched;
    await page.click('.nav-item[title="Playlists"]');
    await expect.poll(() => page.locator('.playlist-card .playlist-name').allTextContents()).toEqual(['Summer mix']);
    expect(await page.textContent('.playlist-card .playlist-meta')).toBe('2 items · 0:04');

    await page.click('.playlist-card');
    await page.click('#playlist-delete');
    await page.click('dialog [data-choice="true"]');
    await expect.poll(() => page.textContent('#content .empty-state')).toMatch(/No playlists yet/);
  });
});
