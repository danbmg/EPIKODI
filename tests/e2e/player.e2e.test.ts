import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeCorruptFile, makeSong, makeUnsupportedVideo, makeVideo } from '../fixtures/sampleMedia';
import { launchApp, stubFolderPicker, waitUntil, type LaunchedApp } from './launch';

describe('media player', () => {
  let launched: LaunchedApp;
  let media: string;

  beforeAll(async () => {
    media = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-media-'));
    makeVideo(path.join(media, 'A Long Video.mp4'), 40, '160x120');
    makeVideo(path.join(media, 'B Short Video.mp4'), 3, '160x120');
    makeUnsupportedVideo(path.join(media, 'C Old Codec.mp4'), 3);
    makeCorruptFile(path.join(media, 'D Corrupt.mp4'));
    makeVideo(path.join(media, 'E Deleted.mp4'), 2, '160x120');
    makeSong(path.join(media, 'one.mp3'), 2, { title: 'First Track', artist: 'The Band', album: 'Album' });
    makeSong(path.join(media, 'two.mp3'), 2, { title: 'Second Track', artist: 'The Band', album: 'Album' });

    launched = await launchApp();
    const { page, app } = launched;
    await page.click('.nav-item[title="Sources"]');
    await stubFolderPicker(app, media);
    await page.click('#add-source');
    await waitUntil(async () => /7 added/.test((await page.textContent('#sources-status')) ?? ''));
    await waitUntil(async () =>
      (await page.evaluate(() => window.epikodi.library.list('video'))).every((v) => v.metadataStatus !== 'pending'),
    );
    await page.click('.nav-item[title="Videos"]');
  }, 90_000);

  afterAll(async () => {
    await launched?.close();
    fs.rmSync(media, { recursive: true, force: true });
  });

  const state = () =>
    launched.page.evaluate(() => {
      const video = document.getElementById('media-element') as HTMLVideoElement;
      return {
        time: video.currentTime,
        paused: video.paused,
        volume: video.volume,
        muted: video.muted,
        stageVisible: !document.getElementById('video-stage')!.hidden,
        title: document.getElementById('np-title')!.textContent,
        subtitle: document.getElementById('np-subtitle')!.textContent,
        error: document.getElementById('stage-error')!.hidden ? null : document.getElementById('stage-error')!.textContent,
      };
    });

  // Revient à la grille si la vidéo est affichée, puis clique sur la vidéo voulue.
  async function openVideo(title: string): Promise<void> {
    if (await launched.page.locator('#video-stage').isVisible()) await launched.page.click('#stage-back');
    await launched.page.click(`.media-card[title="${title}"] ~ .card-play`);
  }

  it('starts playing a video when it is clicked', async () => {
    await openVideo('A Long Video');
    await expect.poll(async () => (await state()).time, { timeout: 10_000 }).toBeGreaterThan(0.5);
    expect(await state()).toMatchObject({ paused: false, stageVisible: true, title: 'A Long Video', error: null });
    expect(await launched.page.getAttribute('#btn-play', 'title')).toMatch(/^Pause/);
    expect(await launched.page.textContent('#time-total')).toBe('0:40');
  });

  it('pauses and resumes with the play button and the space bar', async () => {
    const { page } = launched;
    await page.click('#btn-play');
    await expect.poll(async () => (await state()).paused).toBe(true);
    await page.click('#btn-play');
    await expect.poll(async () => (await state()).paused).toBe(false);
    await page.locator('#btn-play').blur();
    await page.keyboard.press('Space');
    await expect.poll(async () => (await state()).paused).toBe(true);
  });

  it('seeks with the seek bar (the file is streamed by byte ranges)', async () => {
    const { page } = launched;
    await page.locator('#seek').evaluate((input: HTMLInputElement) => {
      input.value = '30';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('change'));
    });
    await expect.poll(async () => (await state()).time).toBeCloseTo(30, 0);
    expect(await page.textContent('#time-current')).toBe('0:30');
  });

  it('changes the volume and mutes', async () => {
    const { page } = launched;
    await page.locator('#volume').evaluate((input: HTMLInputElement) => {
      input.value = '0.4';
      input.dispatchEvent(new Event('input'));
    });
    await expect.poll(async () => (await state()).volume).toBeCloseTo(0.4);
    await page.click('#btn-mute');
    expect((await state()).muted).toBe(true);
    expect(await page.getAttribute('#btn-mute', 'title')).toMatch(/^Unmute/);
    await page.click('#btn-mute');
    expect(await state()).toMatchObject({ muted: false, volume: 0.4 });
  });

  it('plays the video in fullscreen and leaves it', async () => {
    const { page } = launched;
    await page.click('#btn-fullscreen');
    await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
    // La classe est posée par l'événement `fullscreenchange`, un peu après `fullscreenElement`.
    await expect.poll(() => page.evaluate(() => document.body.classList.contains('is-fullscreen'))).toBe(true);
    expect(await page.locator('.sidebar').isVisible()).toBe(false);
    await page.click('#btn-fullscreen');
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  });

  it('goes to the next and previous item of the list', async () => {
    const { page } = launched;
    await page.click('#btn-next');
    await expect.poll(async () => (await state()).title).toBe('B Short Video');
    // Au début du média, "précédent" revient à l'élément d'avant.
    await page.evaluate(() => ((document.getElementById('media-element') as HTMLVideoElement).currentTime = 0));
    await page.click('#btn-prev');
    // A Long Video avait été mise en pause à 30 s : la reprise est proposée.
    await page.click('dialog [data-choice="restart"]');
    await expect.poll(async () => (await state()).title).toBe('A Long Video');
    await expect.poll(async () => (await state()).time, { timeout: 10_000 }).toBeGreaterThan(0.2);
    expect((await state()).time).toBeLessThan(10);
  });

  it('saves the position and offers to resume the video later', async () => {
    const { page } = launched;
    await page.locator('#seek').evaluate((input: HTMLInputElement) => {
      input.value = '20';
      input.dispatchEvent(new Event('change'));
    });
    await expect.poll(async () => (await state()).time).toBeGreaterThan(19);
    await page.click('#btn-play'); // pause → position enregistrée
    await expect
      .poll(async () => (await page.evaluate(() => window.epikodi.library.list('video'))).find((v) => v.title === 'A Long Video')?.position)
      .toBeGreaterThan(19);

    await openVideo('B Short Video');
    await openVideo('A Long Video');
    expect(await page.textContent('dialog')).toMatch(/stopped at 0:2\d/);
    await page.click('dialog [data-choice="resume"]');
    await expect.poll(async () => (await state()).time, { timeout: 10_000 }).toBeGreaterThan(20);
  });

  it('shows a clear message for an unsupported codec instead of a blank player', async () => {
    await openVideo('C Old Codec');
    await expect.poll(async () => (await state()).error, { timeout: 10_000 }).toBe(
      '“C Old Codec” cannot be played: its video codec (mpeg4) is not supported.',
    );
    expect((await state()).paused).toBe(true);
    expect(await launched.page.locator('#btn-play').isDisabled()).toBe(true);
  });

  it('shows a clear message for a corrupted file and for a deleted file', async () => {
    await openVideo('D Corrupt');
    await expect.poll(async () => (await state()).error, { timeout: 10_000 }).toMatch(/unreadable or corrupted/);

    fs.rmSync(path.join(media, 'E Deleted.mp4'));
    await openVideo('E Deleted');
    await expect.poll(async () => (await state()).error, { timeout: 10_000 }).toMatch(/could not be found/);
  });

  it('plays music in the background and moves on to the next track', async () => {
    const { page } = launched;
    await page.click('#stage-back');
    await page.click('.nav-item[title="Music"]');
    await page.click('.track[data-id] >> text=First Track');

    await expect.poll(async () => (await state()).time, { timeout: 10_000 }).toBeGreaterThan(0.2);
    expect(await state()).toMatchObject({ title: 'First Track', subtitle: 'The Band · Album', stageVisible: false, error: null });
    expect(await page.locator('.track.is-playing .track-title').textContent()).toBe('First Track');

    await expect.poll(async () => (await state()).title, { timeout: 10_000 }).toBe('Second Track');
    await expect.poll(() => page.locator('.track.is-playing .track-title').textContent()).toBe('Second Track');
  });
});
