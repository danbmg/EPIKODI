import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeImage, makeVideo } from '../fixtures/sampleMedia';
import { launchApp, stubFolderPicker, waitUntil, type LaunchedApp } from './launch';
import { startServer, type TestServer } from './server';

const MATRIX = {
  id: 603,
  title: 'The Matrix',
  original_title: 'The Matrix',
  overview: 'A hacker learns the truth about his reality.',
  tagline: 'Welcome to the Real World.',
  release_date: '1999-03-31',
  vote_average: 8.2,
  vote_count: 25000,
  runtime: 136,
  genres: [{ name: 'Action' }, { name: 'Science Fiction' }],
  poster_path: '/poster.jpg',
  backdrop_path: '/backdrop.jpg',
};

describe('movie information from TheMovieDB', () => {
  let launched: LaunchedApp;
  let server: TestServer;
  let media: string;
  let userData: string;
  let env: Record<string, string>;

  beforeAll(async () => {
    media = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-media-'));
    makeVideo(path.join(media, 'The.Matrix.1999.1080p.mp4'), 2, '160x120');
    makeVideo(path.join(media, 'Home video.mp4'), 2, '160x120');
    server = await startServer();
    const json = (body: unknown, status = 200) => ({ body: JSON.stringify(body), status, type: 'application/json' });
    const authorized = (url: URL) => url.searchParams.get('api_key') === 'good-key';
    server.set('/3/search/movie', {
      handler: (url) => {
        if (!authorized(url)) return json({ status_message: 'Invalid API key' }, 401);
        return json({ results: /matrix/i.test(url.searchParams.get('query') ?? '') ? [{ id: 603 }] : [] });
      },
    });
    server.set('/3/movie/603', { handler: (url) => (authorized(url) ? json(MATRIX) : json({}, 401)) });
    server.set('/t/p/w500/poster.jpg', { file: makeImage(path.join(media, 'poster.jpg')) });
    server.set('/t/p/w1280/backdrop.jpg', { file: makeImage(path.join(media, 'backdrop.jpg'), 'green', '640x360') });
    env = { EPIKODI_TMDB_URL: server.url, EPIKODI_TMDB_IMAGE_URL: `${server.url}/t/p/` };

    userData = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-e2e-'));
    launched = await launchApp({ userData, env });
    const { page, app } = launched;
    await page.click('.nav-item[title="Sources"]');
    await stubFolderPicker(app, media);
    await page.click('#add-source');
    await waitUntil(async () => (await page.evaluate(() => window.epikodi.library.list('video'))).every((v) => v.metadataStatus === 'done'));
    await page.click('.nav-item[title="Videos"]');
  }, 90_000);

  afterAll(async () => {
    await launched?.close();
    await server?.close();
    fs.rmSync(media, { recursive: true, force: true });
    fs.rmSync(userData, { recursive: true, force: true });
  });

  const searches = () => server.requests.filter((request) => request.startsWith('/3/search/movie')).length;

  async function setKey(key: string): Promise<void> {
    const { page } = launched;
    await page.click('.nav-item[title="Settings"]');
    await page.fill('#tmdb-key', key);
    await page.click('#tmdb-save');
    await expect.poll(() => page.textContent('#tmdb-status')).toBe('API key saved.');
  }

  async function openDetails(title: string): Promise<void> {
    const { page } = launched;
    await page.click('.nav-item[title="Videos"]');
    if (await page.locator('#video-back').count()) await page.click('#video-back');
    await page.click(`.media-card[title="${title}"] .media-title`);
  }

  it('opens the details of a video and asks for an API key', async () => {
    const { page } = launched;
    await openDetails('The.Matrix.1999.1080p');
    await expect.poll(() => page.textContent('#details-title')).toBe('The.Matrix.1999.1080p');
    expect(await page.textContent('.details-file')).toMatch(/Resolution160 × 120/);
    await expect.poll(() => page.textContent('#movie-status')).toBe('Add your TheMovieDB API key in Settings to show posters and synopses.');
    await page.click('#details-settings');
    await expect.poll(() => page.textContent('#content h1')).toBe('Settings');
    expect(searches()).toBe(0);
  });

  it('explains that a key was refused', async () => {
    await setKey('wrong-key');
    await openDetails('The.Matrix.1999.1080p');
    await expect.poll(() => launched.page.textContent('#movie-status')).toBe('Your TheMovieDB API key was refused. Check it in Settings.');
  });

  it('shows the poster, synopsis, year and rating found by file name', async () => {
    const { page } = launched;
    await setKey('good-key');
    await openDetails('The.Matrix.1999.1080p');
    await expect.poll(() => page.textContent('#details-title')).toBe('The Matrix');
    expect(await page.textContent('#details-subtitle')).toBe('The.Matrix.1999.1080p');
    expect(await page.textContent('#movie-year')).toBe('1999');
    expect(await page.textContent('#movie-rating')).toBe('★ 8.2');
    expect(await page.locator('.fact.genre').allTextContents()).toEqual(['Action', 'Science Fiction']);
    expect(await page.textContent('#movie-overview')).toBe('A hacker learns the truth about his reality.');
    await expect.poll(() => page.locator('#movie-poster').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(200);
    const search = server.requests.find((request) => request.startsWith('/3/search/movie') && request.includes('good-key'));
    expect(new URL(search!, server.url).searchParams.get('query')).toBe('The Matrix');
    expect(new URL(search!, server.url).searchParams.get('year')).toBe('1999');
  });

  it('keeps the results in the database instead of asking again', async () => {
    const before = searches();
    await openDetails('The.Matrix.1999.1080p');
    await expect.poll(() => launched.page.textContent('#movie-year')).toBe('1999');

    await launched.app.close();
    launched = await launchApp({ userData, env });
    await openDetails('The.Matrix.1999.1080p');
    await expect.poll(() => launched.page.textContent('#movie-year')).toBe('1999');
    expect(searches()).toBe(before);
  });

  it('searches with another title when nothing matches', async () => {
    const { page } = launched;
    await openDetails('Home video');
    await expect.poll(() => page.textContent('#movie-status')).toBe('No match on TheMovieDB for “Home video”.');
    await page.click('#movie-search');
    await page.fill('dialog .text-input', 'Matrix');
    await page.click('dialog [data-choice="ok"]');
    await expect.poll(() => page.textContent('#details-title')).toBe('The Matrix');
  });

  it('plays the video from its details', async () => {
    const { page } = launched;
    await page.click('#details-play');
    await expect.poll(() => page.textContent('#np-title')).toBe('Home video');
    await expect.poll(() => page.locator('#video-stage').isVisible()).toBe(true);
  });
});
