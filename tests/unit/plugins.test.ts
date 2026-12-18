import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { cleanPluginItems, PluginManager, readManifest, type PluginOptions } from '../../src/main/plugins';
import type { Fetcher } from '../../src/main/podcasts';

// Charge un module CommonJS (code de plugin) comme le fait l'app.
const load = createRequire(__filename);

// Compteurs partagés avec le code des plugins de test (même process).
const calls = globalThis as unknown as { pluginCalls: Record<string, number> };

function writePlugin(root: string, folder: string, code: string, manifest: Record<string, unknown> = {}): string {
  const dir = path.join(root, folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ id: folder, name: `Plugin ${folder}`, version: '1.2.0', main: 'index.js', ...manifest }));
  fs.writeFileSync(path.join(dir, 'index.js'), code);
  return dir;
}

const RADIO = `
exports.activate = (api) => {
  globalThis.pluginCalls.radio = (globalThis.pluginCalls.radio || 0) + 1;
  api.registerSection({
    id: 'stations', title: 'Stations', icon: 'radio',
    load: () => [
      { id: 'a', title: 'Station A', url: 'https://radio.example/a.mp3', live: true, artwork: 'https://radio.example/a.png' },
      { title: 'No address' },
      { title: 'Script', url: 'javascript:alert(1)' },
      { id: 'a', title: 'Station A again', url: 'http://radio.example/a2.mp3', kind: 'video', artwork: 'file:///etc/passwd' },
    ],
  });
  api.registerSource({ id: 'archive', title: 'Archive', load: async () => { throw new Error('server down'); } });
};
exports.deactivate = () => { globalThis.pluginCalls.radioStopped = (globalThis.pluginCalls.radioStopped || 0) + 1; };
exports.fail = () => new Error('boom in a timer');
`;

describe('plugins', () => {
  let root: string;
  let user: string;
  let disabled: string[];
  let changes: number;

  function manager(options: Partial<PluginOptions> = {}): PluginManager {
    return new PluginManager(
      [
        { dir: root, builtIn: true },
        { dir: user, builtIn: false },
      ],
      {
        fetcher: (async () => new Response('{}')) as Fetcher,
        disabled: { get: () => disabled, set: (ids) => (disabled = ids) },
        onChange: () => changes++,
        log: () => {},
        activateTimeoutMs: 200,
        loadTimeoutMs: 200,
        ...options,
      },
    );
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-plugins-'));
    user = path.join(root, '..', `${path.basename(root)}-user`);
    disabled = [];
    changes = 0;
    calls.pluginCalls = {};
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(user, { recursive: true, force: true });
  });

  describe('readManifest', () => {
    it('reads a valid manifest', () => {
      const dir = writePlugin(root, 'radio', '', { description: ' Web radios ' });
      expect(readManifest(dir)).toEqual({ id: 'radio', name: 'Plugin radio', version: '1.2.0', description: 'Web radios', main: path.join(dir, 'index.js') });
    });

    it('explains what is wrong with a manifest', () => {
      fs.mkdirSync(path.join(root, 'empty'));
      expect(() => readManifest(path.join(root, 'empty'))).toThrow('manifest.json is missing.');
      const dir = writePlugin(root, 'bad', '');
      fs.writeFileSync(path.join(dir, 'manifest.json'), '{ nope');
      expect(() => readManifest(dir)).toThrow('not valid JSON');
      expect(() => readManifest(writePlugin(root, 'upper', '', { id: 'Radio FM' }))).toThrow('"id" made of lowercase letters');
      expect(() => readManifest(writePlugin(root, 'noname', '', { name: ' ' }))).toThrow('needs a "name"');
      expect(() => readManifest(writePlugin(root, 'future', '', { apiVersion: 2 }))).toThrow('needs plugin API version 2');
      expect(() => readManifest(writePlugin(root, 'escape', '', { main: '../escape/../../outside.js' }))).toThrow('inside the plugin folder');
      expect(() => readManifest(writePlugin(root, 'missing', '', { main: 'lib/start.js' }))).toThrow('"lib/start.js" does not exist');
    });
  });

  it('starts the plugins and lists their sections and sources', async () => {
    writePlugin(root, 'radio', RADIO);
    fs.mkdirSync(path.join(root, '.hidden'));
    fs.writeFileSync(path.join(root, 'notes.txt'), '');
    const plugins = manager();
    await plugins.loadAll();

    expect(plugins.list()).toEqual([
      {
        id: 'radio',
        name: 'Plugin radio',
        version: '1.2.0',
        description: '',
        builtIn: true,
        status: 'active',
        error: null,
        sections: [{ key: 'radio/stations', pluginId: 'radio', pluginName: 'Plugin radio', title: 'Stations', icon: 'radio' }],
        sources: [{ key: 'radio/archive', pluginId: 'radio', pluginName: 'Plugin radio', title: 'Archive', icon: 'network' }],
      },
    ]);
    expect(calls.pluginCalls.radio).toBe(1);
    expect(changes).toBeGreaterThan(0);
  });

  it('keeps only playable items with http(s) addresses', async () => {
    writePlugin(root, 'radio', RADIO);
    const plugins = manager();
    await plugins.loadAll();
    expect(await plugins.items('radio/stations')).toEqual([
      { id: 'a', title: 'Station A', subtitle: '', description: '', url: 'https://radio.example/a.mp3', kind: 'audio', artwork: 'https://radio.example/a.png', live: true },
      { id: 'a-3', title: 'Station A again', subtitle: '', description: '', url: 'http://radio.example/a2.mp3', kind: 'video', artwork: null, live: false },
    ]);
    expect(() => cleanPluginItems('nope')).toThrow('must return a list');
  });

  it('reports an error of load() without turning the plugin off', async () => {
    writePlugin(root, 'radio', RADIO);
    writePlugin(root, 'slow', `exports.activate = (api) => api.registerSection({ id: 'slow', title: 'Slow', load: () => new Promise(() => {}) });`);
    const plugins = manager();
    await plugins.loadAll();
    await expect(plugins.items('radio/archive')).rejects.toThrow('Plugin radio could not load “Archive”: server down');
    await expect(plugins.items('slow/slow')).rejects.toThrow('it did not answer within 0.2 seconds');
    await expect(plugins.items('radio/unknown')).rejects.toThrow('no longer exists');
    expect(plugins.list().map((plugin) => plugin.status)).toEqual(['active', 'active']);
  });

  it('turns off a plugin that fails to start, without stopping the others', async () => {
    writePlugin(root, 'broken', `exports.activate = () => { throw new Error('missing config'); };`);
    writePlugin(root, 'hanging', `exports.activate = () => new Promise(() => {});`);
    writePlugin(root, 'nothing', `exports.hello = 1;`);
    writePlugin(root, 'syntax', `exports.activate = () => {`);
    writePlugin(root, 'twice', `exports.activate = (api) => { api.registerSection({ id: 'a', title: 'A', load: () => [] }); api.registerSection({ id: 'a', title: 'A', load: () => [] }); };`);
    writePlugin(root, 'radio', RADIO);
    writePlugin(user, 'dup', '', { id: 'radio' });
    const plugins = manager();
    await plugins.loadAll();

    const byId = Object.fromEntries(plugins.list().map((plugin) => [plugin.id, plugin]));
    expect(byId.broken).toMatchObject({ status: 'crashed', error: 'It failed to start and was turned off: missing config', sections: [] });
    expect(byId.hanging).toMatchObject({ status: 'crashed', error: 'It failed to start and was turned off: it did not start within 0.2 seconds' });
    expect(byId.nothing.error).toContain('does not export an activate(api) function');
    expect(byId.syntax.status).toBe('crashed');
    expect(byId.twice).toMatchObject({ status: 'crashed', sections: [] });
    expect(byId.twice.error).toContain('the id "a" is used twice');
    expect(byId.radio.status).toBe('active');
    expect(byId.dup).toMatchObject({ status: 'invalid', builtIn: false, error: 'Another plugin already uses the id "radio".' });
  });

  it('does not start a plugin turned off in the settings', async () => {
    writePlugin(root, 'radio', RADIO);
    disabled = ['radio'];
    const plugins = manager();
    await plugins.loadAll();
    expect(plugins.list()[0]).toMatchObject({ status: 'disabled', sections: [] });
    expect(calls.pluginCalls.radio).toBeUndefined();
    await expect(plugins.items('radio/stations')).rejects.toThrow('no longer exists');
  });

  it('turns a plugin off and on again, reloading its code', async () => {
    const dir = writePlugin(root, 'radio', RADIO);
    const plugins = manager();
    await plugins.loadAll();

    const off = await plugins.setEnabled('radio', false);
    expect(off[0]).toMatchObject({ status: 'disabled', sections: [], sources: [] });
    expect(disabled).toEqual(['radio']);
    expect(calls.pluginCalls.radioStopped).toBe(1);

    fs.writeFileSync(path.join(dir, 'index.js'), RADIO.replace("title: 'Stations'", "title: 'Stations v2'"));
    const on = await plugins.setEnabled('radio', true);
    expect(on[0]).toMatchObject({ status: 'active' });
    expect(on[0].sections[0].title).toBe('Stations v2');
    expect(disabled).toEqual([]);
    await expect(plugins.setEnabled('nope', true)).rejects.toThrow('Unknown plugin: nope');
  });

  it('turns off a plugin whose code throws an uncaught error later', async () => {
    const dir = writePlugin(root, 'radio', RADIO);
    const plugins = manager();
    await plugins.loadAll();
    // Erreur créée dans le fichier du plugin : sa pile pointe vers le dossier du plugin.
    const plugin = load(path.join(dir, 'index.js')) as { fail(): Error };
    expect(plugins.handleUncaught(new Error('not from a plugin'))).toBe(false);
    expect(plugins.handleUncaught('a string')).toBe(false);
    expect(plugins.handleUncaught(plugin.fail())).toBe(true);
    expect(plugins.list()[0]).toMatchObject({ status: 'crashed', error: 'It crashed and was turned off: boom in a timer', sections: [] });
    expect(calls.pluginCalls.radioStopped).toBe(1);
  });

  it('ignores registrations made after the plugin was turned off', async () => {
    writePlugin(root, 'late', `exports.activate = (api) => { globalThis.lateApi = api; };`);
    const plugins = manager();
    await plugins.loadAll();
    await plugins.setEnabled('late', false);
    (globalThis as unknown as { lateApi: { registerSection(definition: unknown): void } }).lateApi.registerSection({ id: 'x', title: 'X', load: () => [] });
    await plugins.setEnabled('late', true);
    expect(plugins.list()[0].sections).toEqual([]);
  });
});

describe('SomaFM example plugin', () => {
  const plugin = load('../../plugins/somafm-radio/index.js') as { activate(api: unknown): void };
  const manifest = readManifest(path.resolve(__dirname, '../../plugins/somafm-radio'));

  function loadChannels(response: Response): Promise<unknown> {
    let loader: () => Promise<unknown> = async () => [];
    const requested: string[] = [];
    plugin.activate({
      fetch: async (url: string) => {
        requested.push(url);
        return response;
      },
      registerSection: (definition: { id: string; icon: string; load: () => Promise<unknown> }) => {
        expect(definition).toMatchObject({ id: 'radio', title: 'Radio', icon: 'radio' });
        loader = definition.load;
      },
    });
    return loader().finally(() => expect(requested).toEqual(['https://somafm.com/channels.json']));
  }

  it('has a valid manifest', () => {
    expect(manifest).toMatchObject({ id: 'somafm-radio', name: 'SomaFM Radio' });
  });

  it('lists the channels, most listened first', async () => {
    const channels = [
      { id: 'dronezone', title: 'Drone Zone', description: 'Atmospheric textures.', genre: 'ambient|space', listeners: '90', largeimage: 'https://api.somafm.com/logos/256/dronezone256.png' },
      { id: 'groovesalad', title: 'Groove Salad', description: 'Ambient beats.', genre: 'ambient|electronic', listeners: '1500', image: 'https://api.somafm.com/logos/120/groovesalad120.png' },
      { title: 'No id' },
    ];
    const items = cleanPluginItems(await loadChannels(Response.json({ channels })));
    expect(items).toEqual([
      {
        id: 'groovesalad',
        title: 'Groove Salad',
        subtitle: 'Ambient, Electronic · 1,500 listening',
        description: 'Ambient beats.',
        url: 'https://ice1.somafm.com/groovesalad-128-mp3',
        kind: 'audio',
        artwork: 'https://api.somafm.com/logos/120/groovesalad120.png',
        live: true,
      },
      expect.objectContaining({ id: 'dronezone', subtitle: 'Ambient, Space · 90 listening', url: 'https://ice1.somafm.com/dronezone-128-mp3' }),
    ]);
  });

  it('explains when SomaFM does not answer properly', async () => {
    await expect(loadChannels(new Response('busy', { status: 503 }))).rejects.toThrow('SomaFM answered with HTTP 503');
    await expect(loadChannels(Response.json({ error: 'x' }))).rejects.toThrow('unexpected answer');
  });
});
