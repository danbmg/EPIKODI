import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeSong } from '../fixtures/sampleMedia';
import { launchApp, type LaunchedApp } from './launch';
import { startServer, type TestServer } from './server';

function writePlugin(root: string, id: string, code: string, name = id): void {
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ id, name, version: '1.0.0', description: `The ${name} test plugin.`, main: 'index.js' }));
  fs.writeFileSync(path.join(dir, 'index.js'), code);
}

describe('plugins', () => {
  let launched: LaunchedApp;
  let server: TestServer;
  let plugins: string;
  let media: string;
  let userData: string;
  let env: Record<string, string>;

  beforeAll(async () => {
    media = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-media-'));
    server = await startServer();
    server.set('/one.mp3', { file: makeSong(path.join(media, 'one.mp3'), 30), type: 'audio/mpeg' });
    server.set('/two.mp3', { file: makeSong(path.join(media, 'two.mp3'), 30), type: 'audio/mpeg' });

    plugins = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-plugins-'));
    const items = JSON.stringify([
      { id: 'one', title: 'Station One', subtitle: 'Jazz', description: 'Smooth jazz all day.', url: `${server.url}/one.mp3` },
      { id: 'two', title: 'Station Two', subtitle: 'Rock', url: `${server.url}/two.mp3` },
    ]);
    writePlugin(
      plugins,
      'test-radio',
      `exports.activate = (api) => {
        api.registerSection({ id: 'stations', title: 'Test radio', icon: 'radio', load: () => ${items} });
        api.registerSource({ id: 'archive', title: 'Test archive', load: async () => ${items}.slice(1) });
      };`,
      'Test Radio',
    );
    writePlugin(plugins, 'broken', `exports.activate = () => { throw new Error('missing settings file'); };`, 'Broken');
    writePlugin(
      plugins,
      'timebomb',
      `exports.activate = (api) => {
        api.registerSection({ id: 'bomb', title: 'Time bomb', load: () => [] });
        setTimeout(() => { throw new Error('boom later'); }, 1500);
      };`,
      'Time Bomb',
    );
    fs.mkdirSync(path.join(plugins, 'no-manifest'));

    userData = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-e2e-'));
    env = { EPIKODI_PLUGINS_DIR: plugins };
    launched = await launchApp({ userData, env });
  }, 60_000);

  afterAll(async () => {
    await launched?.close();
    await server?.close();
    for (const dir of [media, plugins, userData]) fs.rmSync(dir, { recursive: true, force: true });
  });

  const navLabels = () => launched.page.locator('.nav-item').allTextContents();

  it('adds the sections of the plugins to the sidebar', async () => {
    await expect.poll(navLabels).toEqual(['Videos', 'Music', 'Playlists', 'Podcasts', 'Test radio', 'Time bomb', 'Sources', 'Settings']);
  });

  it('lists the items of a plugin section and plays them', async () => {
    const { page } = launched;
    await page.click('.nav-item[title="Test radio"]');
    expect(await page.textContent('#content h1')).toBe('Test radio');
    expect(await page.textContent('#content .section-count')).toBe('From the Test Radio plugin');
    await expect.poll(() => page.locator('.plugin-item-title').allTextContents()).toEqual(['Station One', 'Station Two']);
    expect(await page.textContent('.plugin-item[data-item-id="one"] .plugin-item-subtitle')).toBe('Jazz');
    expect(await page.textContent('.plugin-item[data-item-id="one"] .plugin-item-description')).toBe('Smooth jazz all day.');

    await page.click('.plugin-item[data-item-id="one"]');
    await expect.poll(() => page.textContent('#np-title')).toBe('Station One');
    expect(await page.textContent('#np-subtitle')).toBe('Jazz');
    await expect.poll(() => page.locator('#media-element').evaluate((media: HTMLMediaElement) => media.currentTime > 0)).toBe(true);
    await expect.poll(() => page.locator('.plugin-item.is-playing .plugin-item-title').textContent()).toBe('Station One');
    expect(server.requests).toContain('/one.mp3');

    // La liste de la section devient la file : "suivant" passe à la deuxième station.
    await page.click('#btn-next');
    await expect.poll(() => page.textContent('#np-title')).toBe('Station Two');
  });

  it('turns off a plugin that crashes, and the app keeps working', async () => {
    const { page } = launched;
    // L'erreur de "timebomb" arrive après son démarrage : sa section disparaît.
    await expect.poll(navLabels, { timeout: 10_000 }).not.toContain('Time bomb');
    await page.click('.nav-item[title="Settings"]');
    const row = (id: string) => page.locator(`.plugin[data-plugin-id="${id}"]`);
    await expect.poll(() => row('timebomb').locator('.plugin-error').textContent()).toBe('It crashed and was turned off: boom later');
    expect(await row('timebomb').locator('[data-status]').textContent()).toBe('Crashed');
    expect(await row('broken').locator('.plugin-error').textContent()).toBe('It failed to start and was turned off: missing settings file');
    expect(await row('broken').locator('.switch').isChecked()).toBe(false);
    expect(await row('no-manifest').locator('.plugin-error').textContent()).toBe('manifest.json is missing.');
    expect(await row('no-manifest').locator('.switch').isDisabled()).toBe(true);
    expect(await row('test-radio').locator('.plugin-adds').textContent()).toBe('Adds the “Test radio” section and the “Test archive” source.');
    expect(await row('test-radio').locator('.tag').first().textContent()).toBe('Built-in');

    await page.click('.nav-item[title="Videos"]');
    await expect.poll(() => page.textContent('#content h1')).toBe('Videos');
  });

  it('shows the sources of the plugins in Sources', async () => {
    const { page } = launched;
    await page.click('.nav-item[title="Sources"]');
    const source = page.locator('.plugin-source[data-view="test-radio/archive"]');
    await expect.poll(() => source.locator('summary').textContent()).toBe('Test archiveTest Radio');
    await source.locator('summary').click();
    await expect.poll(() => source.locator('.plugin-item-title').allTextContents()).toEqual(['Station Two']);
    await source.locator('.plugin-item').click();
    await expect.poll(() => page.textContent('#np-title')).toBe('Station Two');
  });

  it('turns plugins off and on from Settings, and remembers it', async () => {
    const { page } = launched;
    await page.click('.nav-item[title="Settings"]');
    await page.click('.plugin[data-plugin-id="test-radio"] .switch');
    await expect.poll(navLabels).toEqual(['Videos', 'Music', 'Playlists', 'Podcasts', 'Sources', 'Settings']);
    await expect.poll(() => page.locator('.plugin[data-plugin-id="test-radio"] .plugin-adds').count()).toBe(0);

    await launched.app.close();
    launched = await launchApp({ userData, env });
    await launched.page.click('.nav-item[title="Settings"]');
    expect(await navLabels()).not.toContain('Test radio');
    await expect.poll(() => launched.page.locator('.plugin[data-plugin-id="test-radio"] .switch').isChecked()).toBe(false);

    // Réactivé : la section revient, et un plugin planté peut être relancé.
    await launched.page.click('.plugin[data-plugin-id="test-radio"] .switch');
    await expect.poll(navLabels).toContain('Test radio');
    await launched.page.click('.plugin[data-plugin-id="broken"] .switch');
    await expect.poll(() => launched.page.locator('.plugin[data-plugin-id="broken"] .plugin-error').textContent()).toBe(
      'It failed to start and was turned off: missing settings file',
    );
    await expect.poll(() => launched.page.locator('.plugin[data-plugin-id="broken"] .switch').isChecked()).toBe(false);
  });

  it('shows the error of a plugin section that cannot load', async () => {
    const { page } = launched;
    fs.writeFileSync(
      path.join(plugins, 'test-radio', 'index.js'),
      `exports.activate = (api) => api.registerSection({ id: 'stations', title: 'Test radio', icon: 'radio', load: () => { throw new Error('radio server is down'); } });`,
    );
    await page.click('.nav-item[title="Settings"]');
    await page.click('.plugin[data-plugin-id="test-radio"] .switch');
    await expect.poll(navLabels).not.toContain('Test radio');
    await page.click('.plugin[data-plugin-id="test-radio"] .switch:not([disabled])');
    await page.click('.nav-item[title="Test radio"]');
    await expect.poll(() => page.textContent('.plugin-items .status')).toBe('Test Radio could not load “Test radio”: radio server is down');
    await page.click('#plugin-refresh');
    await expect.poll(() => page.textContent('.plugin-items .status')).toBe('Test Radio could not load “Test radio”: radio server is down');
  });
});
