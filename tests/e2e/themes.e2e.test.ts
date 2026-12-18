import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchApp, type LaunchedApp } from './launch';

describe('themes', () => {
  let launched: LaunchedApp;
  let userData: string;
  let themes: string;

  beforeAll(async () => {
    userData = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-e2e-'));
    themes = path.join(userData, 'themes');
    fs.mkdirSync(themes);
    fs.writeFileSync(
      path.join(themes, 'ocean.css'),
      `/* name: Ocean */
      :root {
        color-scheme: dark;
        --bg: #001f3f;
        --accent: #39cccc;
        --surface: url(http://127.0.0.1:9/track.png);
      }
      body { display: none; }`,
    );
    fs.writeFileSync(path.join(themes, 'broken.css'), 'body { color: red; }');
    launched = await launchApp({ userData });
  }, 60_000);

  afterAll(async () => {
    await launched?.close();
    fs.rmSync(userData, { recursive: true, force: true });
  });

  const background = () => launched.page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  const option = (id: string) => launched.page.locator(`.theme-option[data-theme-id="${id}"]`);

  it('starts with the dark theme', async () => {
    await expect.poll(() => launched.page.getAttribute('html', 'data-theme')).toBe('dark');
    expect(await background()).toBe('rgb(15, 17, 21)');
  });

  it('lists the built-in and custom themes in Settings', async () => {
    const { page } = launched;
    await page.click('.nav-item[title="Settings"]');
    await expect.poll(() => page.locator('.theme-option .theme-name').allTextContents()).toEqual(['Dark', 'Light', 'BrokenCustom', 'OceanCustom']);
    expect(await option('dark').getAttribute('aria-checked')).toBe('true');
    expect(await option('broken').isDisabled()).toBe(true);
    expect(await option('broken').locator('.theme-error').textContent()).toBe('This file has no CSS variables (lines like "--bg: #101217;").');
  });

  it('applies a theme at once, without restarting', async () => {
    const { page } = launched;
    await option('light').click();
    await expect.poll(background).toBe('rgb(243, 244, 247)');
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('light');
    expect(await option('light').getAttribute('aria-checked')).toBe('true');
    expect(await option('dark').getAttribute('aria-checked')).toBe('false');
    expect(await page.locator('.nav-item').count()).toBeGreaterThan(0);
  });

  it('applies only the safe variables of a custom theme', async () => {
    const { page } = launched;
    await option('ocean').click();
    await expect.poll(background).toBe('rgb(0, 31, 63)');
    const styles = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      return {
        accent: root.getPropertyValue('--accent').trim(),
        // Variable non redéfinie par Ocean : celle du thème clair a été retirée.
        text: root.getPropertyValue('--text').trim(),
        surface: root.getPropertyValue('--surface').trim(),
        body: getComputedStyle(document.body).display,
      };
    });
    expect(styles).toEqual({ accent: '#39cccc', text: '#e8eaf0', surface: '#161920', body: 'block' });
  });

  it('remembers the theme and picks up new theme files', async () => {
    fs.writeFileSync(path.join(themes, 'sunset.css'), ':root { color-scheme: light; --bg: #ffe4c4; }');
    await launched.app.close();
    launched = await launchApp({ userData });
    await expect.poll(() => launched.page.getAttribute('html', 'data-theme')).toBe('ocean');
    expect(await background()).toBe('rgb(0, 31, 63)');

    await launched.page.click('.nav-item[title="Settings"]');
    await option('sunset').click();
    await expect.poll(background).toBe('rgb(255, 228, 196)');

    // Fichier du thème choisi supprimé : retour au thème sombre au démarrage.
    fs.rmSync(path.join(themes, 'sunset.css'));
    await launched.app.close();
    launched = await launchApp({ userData });
    await expect.poll(() => launched.page.getAttribute('html', 'data-theme')).toBe('dark');
    expect(await background()).toBe('rgb(15, 17, 21)');
  });
});
