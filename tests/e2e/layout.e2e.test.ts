import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp, type LaunchedApp } from './launch';

// "Radio" vient du plugin SomaFM livré avec l'app.
const SECTIONS = ['Videos', 'Music', 'Playlists', 'Podcasts', 'Radio', 'Sources', 'Settings'];

describe('main window layout', () => {
  let launched: LaunchedApp;

  beforeAll(async () => {
    launched = await launchApp();
  });

  afterAll(async () => {
    await launched?.close();
  });

  async function resize(width: number, height: number): Promise<void> {
    await launched.app.evaluate(
      ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size.width, size.height),
      { width, height },
    );
    await expect.poll(() => launched.page.evaluate(() => window.innerWidth)).toBe(width);
  }

  it('lists the sections in the sidebar', async () => {
    const labels = await launched.page.locator('.nav-item').evaluateAll((items) =>
      items.map((item) => item.getAttribute('title')),
    );
    expect(labels).toEqual(SECTIONS);
  });

  it('changes the content area when a section is clicked', async () => {
    const { page } = launched;
    for (const label of SECTIONS) {
      await page.click(`.nav-item[title="${label}"]`);
      await expect.poll(() => page.locator('#content h1').textContent()).toBe(label);
      expect(await page.getAttribute(`.nav-item[title="${label}"]`, 'aria-current')).toBe('page');
      expect(await page.locator('.nav-item[aria-current]').count()).toBe(1);
    }
  });

  it('shows the player bar at the bottom of the window', async () => {
    const { page } = launched;
    const bar = await page.locator('#player-bar').boundingBox();
    const height = await page.evaluate(() => window.innerHeight);
    expect(bar).not.toBeNull();
    expect(Math.round(bar!.y + bar!.height)).toBe(height);
    expect(await page.locator('#player-bar').isVisible()).toBe(true);
  });

  it('adapts the layout when the window is resized', async () => {
    const { page } = launched;
    const sidebarWidth = () => page.locator('.sidebar').evaluate((node) => node.getBoundingClientRect().width);
    const overflows = () =>
      page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

    await resize(1280, 800);
    expect(await sidebarWidth()).toBeGreaterThan(150);
    expect(await page.locator('.nav-label').first().isVisible()).toBe(true);

    await resize(700, 500);
    expect(await sidebarWidth()).toBeLessThan(80);
    expect(await page.locator('.nav-label').first().isVisible()).toBe(false);
    expect(await overflows()).toBe(false);
    const bar = await page.locator('#player-bar').boundingBox();
    expect(Math.round(bar!.y + bar!.height)).toBe(500);
  });
});
