import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeSong, makeVideo } from '../fixtures/sampleMedia';
import { launchApp, stubFolderPicker, type LaunchedApp } from './launch';

describe('browse and search the library', () => {
  let launched: LaunchedApp;
  let media: string;

  beforeAll(async () => {
    media = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-media-'));
    makeVideo(path.join(media, 'Big Movie.mp4'), 4);
    makeVideo(path.join(media, 'Another Clip.mp4'), 1);
    makeVideo(path.join(media, 'Ébauche.mp4'), 2);
    makeSong(path.join(media, 'b.mp3'), 2, { title: 'Zebra Song', artist: 'Some Band', album: 'First Album' });
    makeSong(path.join(media, 'a.mp3'), 3, { title: 'Alpha Song' });
    launched = await launchApp();
  }, 60_000);

  afterAll(async () => {
    await launched?.close();
    fs.rmSync(media, { recursive: true, force: true });
  });

  const cardTitles = () => launched.page.locator('.media-card .media-title').allTextContents();
  const trackTitles = () => launched.page.locator('.track .track-title').allTextContents();

  it('invites the user to add a folder while the library is empty', async () => {
    const { page } = launched;
    await expect.poll(() => page.textContent('#library-results')).toMatch(/No videos yet/);
    await page.click('#library-results .button');
    await expect.poll(() => page.locator('#content h1').textContent()).toBe('Sources');
  });

  it('shows videos as a grid of thumbnails with title and duration', async () => {
    const { page, app } = launched;
    await stubFolderPicker(app, media);
    await page.click('#add-source');
    await expect.poll(() => page.textContent('#sources-status')).toMatch(/5 added/);
    await expect
      .poll(async () => (await page.evaluate(() => window.epikodi.library.list('video'))).every((v) => v.thumbnail), { timeout: 20_000 })
      .toBe(true);

    await page.click('.nav-item[title="Videos"]');
    await expect.poll(cardTitles).toEqual(['Another Clip', 'Big Movie', 'Ébauche']);
    expect(await page.textContent('#library-count')).toBe('3 videos');
    expect(await page.locator('.media-card .badge').allTextContents()).toEqual(['0:01', '0:04', '0:02']);
    // Les miniatures sont bien servies par le protocole epikodi:// et décodées.
    await expect
      .poll(() => page.locator('.media-card img').evaluateAll((imgs) => imgs.map((img) => (img as HTMLImageElement).naturalWidth)))
      .toEqual([480, 480, 480]);
  });

  it('filters items by title as the user types', async () => {
    const { page } = launched;
    await page.fill('#library-search', 'movie');
    await expect.poll(cardTitles).toEqual(['Big Movie']);
    await page.fill('#library-search', 'ebauche');
    await expect.poll(cardTitles).toEqual(['Ébauche']);
    await page.fill('#library-search', 'zzz');
    await expect.poll(() => page.textContent('#library-results')).toMatch(/No video matches “zzz”/);
    await page.fill('#library-search', '');
    await expect.poll(cardTitles).toHaveLength(3);
  });

  it('sorts by name, date added and duration, in both directions', async () => {
    const { page } = launched;
    await page.selectOption('#library-sort', 'duration');
    await expect.poll(cardTitles).toEqual(['Another Clip', 'Ébauche', 'Big Movie']);
    await page.click('#library-direction');
    await expect.poll(cardTitles).toEqual(['Big Movie', 'Ébauche', 'Another Clip']);
    await page.selectOption('#library-sort', 'name');
    await expect.poll(cardTitles).toEqual(['Ébauche', 'Big Movie', 'Another Clip']);
    await page.selectOption('#library-sort', 'added');
    await expect.poll(cardTitles).toHaveLength(3);
    await page.click('#library-direction');
    await page.selectOption('#library-sort', 'name');
  });

  it('shows music as a list with title, artist, album and duration', async () => {
    const { page } = launched;
    await page.click('.nav-item[title="Music"]');
    await expect.poll(trackTitles).toEqual(['Alpha Song', 'Zebra Song']);
    const rows = await page.locator('.track').evaluateAll((trs) =>
      trs.map((tr) => [...tr.querySelectorAll('td:not(.track-actions)')].map((td) => td.textContent)),
    );
    expect(rows).toEqual([
      ['Alpha Song', '—', '—', '0:03'],
      ['Zebra Song', 'Some Band', 'First Album', '0:02'],
    ]);

    await page.fill('#library-search', 'zeb');
    await expect.poll(trackTitles).toEqual(['Zebra Song']);
  });

  it('keeps the search of each section when switching sections', async () => {
    const { page } = launched;
    await page.click('.nav-item[title="Videos"]');
    await expect.poll(cardTitles).toHaveLength(3);
    await page.click('.nav-item[title="Music"]');
    expect(await page.inputValue('#library-search')).toBe('zeb');
    await expect.poll(trackTitles).toEqual(['Zebra Song']);
  });
});
