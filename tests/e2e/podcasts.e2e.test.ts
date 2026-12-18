import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeSong } from '../fixtures/sampleMedia';
import { makeFeed, type TestEpisode } from '../fixtures/feeds';
import { launchApp, type LaunchedApp } from './launch';
import { startServer, type TestServer } from './server';

describe('podcasts', () => {
  let launched: LaunchedApp;
  let server: TestServer;
  let media: string;

  const episode = (n: number): TestEpisode => ({
    title: `Episode ${n}`,
    guid: `ep-${n}`,
    url: `${server.url}/ep${n}.mp3`,
    date: new Date(Date.UTC(2026, 0, n, 12)).toUTCString(),
    duration: '0:03',
  });

  beforeAll(async () => {
    media = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-media-'));
    server = await startServer();
    for (const n of [1, 2, 3]) server.set(`/ep${n}.mp3`, { file: makeSong(path.join(media, `ep${n}.mp3`), 3) });
    server.set('/feed.xml', { body: makeFeed('Test Cast', [episode(2), episode(1)]), type: 'application/rss+xml' });
    server.set('/page.html', { body: '<html><body>Not a feed</body></html>', type: 'text/html' });
    launched = await launchApp();
    await launched.page.click('.nav-item[title="Podcasts"]');
  });

  afterAll(async () => {
    await launched?.close();
    await server?.close();
    fs.rmSync(media, { recursive: true, force: true });
  });

  const episodeTitles = () => launched.page.locator('#episode-list .episode-title').allTextContents();

  async function subscribe(url: string): Promise<void> {
    await launched.page.click('#add-podcast');
    await launched.page.fill('dialog .text-input', url);
    await launched.page.click('dialog [data-choice="ok"]');
  }

  it('explains why a feed cannot be added', async () => {
    const { page } = launched;
    expect(await page.textContent('#content .empty-state')).toMatch(/No podcasts yet/);
    await subscribe('not an address');
    await expect.poll(() => page.textContent('#podcasts-status')).toMatch(/not a valid address/);
    await subscribe(`${server.url}/page.html`);
    await expect.poll(() => page.textContent('#podcasts-status')).toBe('This address does not point to a podcast RSS feed.');
    await subscribe(`${server.url}/missing.xml`);
    await expect.poll(() => page.textContent('#podcasts-status')).toBe('Could not load the feed: the server answered 404.');
  });

  it('subscribes to a feed and lists its episodes with date and duration', async () => {
    const { page } = launched;
    await subscribe(`${server.url}/feed.xml`);
    await expect.poll(() => page.textContent('#content h1')).toBe('Test Cast');
    expect(await page.textContent('.podcast-author')).toBe('Jane Doe');
    expect(await episodeTitles()).toEqual(['Episode 2', 'Episode 1']);
    expect(await page.locator('#episode-list .episode-meta').allTextContents()).toEqual(['Jan 2, 2026 · 0:03', 'Jan 1, 2026 · 0:03']);

    await page.click('#podcast-back');
    expect(await page.textContent('.podcast-card .podcast-name')).toBe('Test Cast');
    expect(await page.locator('.podcast-card .podcast-meta').allTextContents()).toEqual(['Jane Doe', '2 episodes']);
  });

  it('streams an episode and marks it as played at the end', async () => {
    const { page } = launched;
    await page.click('.podcast-card');
    await page.click('#episode-list .episode:has-text("Episode 1")');
    await expect.poll(() => page.textContent('#np-title')).toBe('Episode 1');
    expect(await page.textContent('#np-subtitle')).toBe('Test Cast');
    expect(server.requests).toContain('/ep1.mp3');
    await expect.poll(() => page.locator('.episode.is-playing .episode-title').textContent()).toBe('Episode 1');

    await expect.poll(() => page.locator('.episode.is-played .episode-title').allTextContents(), { timeout: 10_000 }).toEqual(['Episode 1']);
    expect(await page.textContent('.episode.is-played .episode-badge')).toBe('Played');

    await page.click('.episode:has-text("Episode 1") [data-action="toggle-played"]');
    await expect.poll(() => page.locator('.episode.is-played').count()).toBe(0);
    await page.click('.episode:has-text("Episode 2") [data-action="toggle-played"]');
    await expect.poll(() => page.locator('.episode.is-played .episode-title').allTextContents()).toEqual(['Episode 2']);
  });

  it('shows a clear message when an episode cannot be downloaded', async () => {
    const { page } = launched;
    server.remove('/ep2.mp3');
    await page.click('#episode-list .episode:has-text("Episode 2")');
    await expect.poll(() => page.textContent('#np-subtitle'), { timeout: 10_000 }).toMatch(/“Episode 2” cannot be played: the address is unreachable/);
  });

  it('finds new episodes when refreshed, then unsubscribes', async () => {
    const { page } = launched;
    server.set('/feed.xml', { body: makeFeed('Test Cast', [episode(3), episode(2), episode(1)]), type: 'application/rss+xml' });
    await page.click('#podcast-refresh');
    await expect.poll(() => page.textContent('#podcast-status')).toBe('1 new episode.');
    expect(await episodeTitles()).toEqual(['Episode 3', 'Episode 2', 'Episode 1']);
    expect(await page.locator('.episode.is-played .episode-title').allTextContents()).toEqual(['Episode 2']); // conservé

    await page.click('#podcast-remove');
    await page.click('dialog [data-choice="true"]');
    await expect.poll(() => page.textContent('#content .empty-state')).toMatch(/No podcasts yet/);
  });
});
