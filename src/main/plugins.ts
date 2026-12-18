import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { UserError } from './errors';
import type { Fetcher } from './podcasts';
import type { MediaKind, PluginInfo, PluginItem, PluginView } from '../shared/media';

export const PLUGIN_API_VERSION = 1;

// Icônes de la sidebar qu'un plugin peut choisir.
export const PLUGIN_ICONS = ['plugin', 'radio', 'music', 'videos', 'podcasts', 'network', 'link', 'playlist'] as const;

const ID = /^[a-z0-9][a-z0-9-]{0,49}$/;
const MAX_ITEMS = 1000;

export interface PluginFolder {
  dir: string;
  builtIn: boolean;
}

// Ce que reçoit `load()` d'une section ou d'une source : la liste à afficher.
type Loader = () => unknown;

interface ViewDefinition {
  view: PluginView;
  load: Loader;
}

interface Manifest {
  id: string;
  name: string;
  version: string;
  description: string;
  main: string;
}

interface LoadedPlugin {
  folder: string;
  builtIn: boolean;
  manifest: Manifest | null;
  status: PluginInfo['status'];
  error: string | null;
  sections: ViewDefinition[];
  sources: ViewDefinition[];
  module: { deactivate?: () => unknown } | null;
  // Change à chaque (dés)activation : les appels tardifs d'une ancienne activation sont ignorés.
  generation: number;
}

// API donnée au plugin dans `activate(api)`.
export interface PluginApi {
  apiVersion: number;
  plugin: { id: string; name: string; version: string; dir: string };
  registerSection(definition: { id: string; title: string; icon?: string; load: Loader }): void;
  registerSource(definition: { id: string; title: string; load: Loader }): void;
  fetch: Fetcher;
  log(...args: unknown[]): void;
}

export interface PluginOptions {
  fetcher: Fetcher;
  // Liste des plugins désactivés (enregistrée dans les réglages).
  disabled: { get(): string[]; set(ids: string[]): void };
  onChange?: () => void;
  log?: (pluginId: string, ...args: unknown[]) => void;
  activateTimeoutMs?: number;
  loadTimeoutMs?: number;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function withTimeout<T>(work: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

// 5000 -> "5 seconds", 200 -> "0.2 seconds"
function seconds(ms: number): string {
  const value = Number((ms / 1000).toFixed(1));
  return `${value} second${value === 1 ? '' : 's'}`;
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function httpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

// Garde seulement les éléments jouables bien formés (titre + adresse http(s)).
export function cleanPluginItems(value: unknown): PluginItem[] {
  if (!Array.isArray(value)) throw new Error('load() must return a list of items.');
  const items: PluginItem[] = [];
  const ids = new Set<string>();
  for (const [index, raw] of value.entries()) {
    if (items.length >= MAX_ITEMS) break;
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const title = text(item.title, 200);
    const url = httpUrl(item.url);
    if (!title || !url) continue;
    let id = text(item.id, 100) || String(index);
    if (ids.has(id)) id = `${id}-${index}`;
    ids.add(id);
    items.push({
      id,
      title,
      subtitle: text(item.subtitle, 300),
      description: text(item.description, 2000),
      url,
      kind: (item.kind === 'video' ? 'video' : 'audio') satisfies MediaKind,
      artwork: httpUrl(item.artwork),
      live: item.live === true,
    });
  }
  return items;
}

// Lit et vérifie le manifest.json d'un dossier de plugin.
export function readManifest(folder: string): Manifest {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new UserError(code === 'ENOENT' ? 'manifest.json is missing.' : `manifest.json is not valid JSON: ${message(error)}`);
  }
  if (!raw || typeof raw !== 'object') throw new UserError('manifest.json must contain an object.');
  const data = raw as Record<string, unknown>;
  const id = data.id;
  if (typeof id !== 'string' || !ID.test(id)) {
    throw new UserError('manifest.json needs an "id" made of lowercase letters, digits and dashes.');
  }
  const name = text(data.name, 60);
  if (!name) throw new UserError('manifest.json needs a "name".');
  const apiVersion = data.apiVersion ?? PLUGIN_API_VERSION;
  if (apiVersion !== PLUGIN_API_VERSION) {
    throw new UserError(`This plugin needs plugin API version ${String(apiVersion)}; this EpiKodi provides version ${PLUGIN_API_VERSION}.`);
  }
  const main = typeof data.main === 'string' && data.main ? data.main : 'index.js';
  const entry = path.resolve(folder, main);
  if (!entry.startsWith(path.resolve(folder) + path.sep)) throw new UserError('"main" must point to a file inside the plugin folder.');
  if (!fs.existsSync(entry)) throw new UserError(`The main file "${main}" does not exist.`);
  return { id, name, version: text(data.version, 30) || '0.0.0', description: text(data.description, 500), main: entry };
}

// Charge les plugins (un dossier par plugin, avec un manifest.json) et les isole :
// un plugin qui plante au démarrage, ou plus tard par une erreur non rattrapée, est désactivé.
export class PluginManager {
  private plugins: LoadedPlugin[] = [];
  private readonly activateTimeoutMs: number;
  private readonly loadTimeoutMs: number;

  constructor(
    private readonly folders: PluginFolder[],
    private readonly options: PluginOptions,
  ) {
    this.activateTimeoutMs = options.activateTimeoutMs ?? 5000;
    this.loadTimeoutMs = options.loadTimeoutMs ?? 15_000;
  }

  // Découvre les plugins puis démarre ceux qui sont activés.
  async loadAll(): Promise<void> {
    this.plugins = this.discover();
    const disabled = new Set(this.options.disabled.get());
    for (const plugin of this.plugins) {
      if (plugin.manifest && disabled.has(plugin.manifest.id)) plugin.status = 'disabled';
    }
    await Promise.all(this.plugins.filter((plugin) => plugin.status === 'starting').map((plugin) => this.activate(plugin)));
    this.changed();
  }

  list(): PluginInfo[] {
    return this.plugins.map((plugin) => ({
      id: plugin.manifest?.id ?? path.basename(plugin.folder),
      name: plugin.manifest?.name ?? path.basename(plugin.folder),
      version: plugin.manifest?.version ?? '',
      description: plugin.manifest?.description ?? '',
      builtIn: plugin.builtIn,
      status: plugin.status,
      error: plugin.error,
      sections: plugin.status === 'active' ? plugin.sections.map((definition) => definition.view) : [],
      sources: plugin.status === 'active' ? plugin.sources.map((definition) => definition.view) : [],
    }));
  }

  // Éléments d'une section ou d'une source ("<plugin>/<id>").
  async items(key: string): Promise<PluginItem[]> {
    for (const plugin of this.plugins) {
      const definition = [...plugin.sections, ...plugin.sources].find((candidate) => candidate.view.key === key);
      if (!definition) continue;
      if (plugin.status !== 'active') throw new UserError(`The ${plugin.manifest?.name} plugin is turned off.`);
      try {
        const result = await withTimeout(
          Promise.resolve().then(() => definition.load()),
          this.loadTimeoutMs,
          `it did not answer within ${seconds(this.loadTimeoutMs)}`,
        );
        return cleanPluginItems(result);
      } catch (error) {
        throw new UserError(`${plugin.manifest?.name} could not load “${definition.view.title}”: ${message(error)}`);
      }
    }
    throw new UserError('This plugin section no longer exists.');
  }

  async setEnabled(id: string, enabled: boolean): Promise<PluginInfo[]> {
    const plugin = this.plugins.find((candidate) => candidate.manifest?.id === id);
    if (!plugin) throw new UserError(`Unknown plugin: ${id}`);
    const disabled = new Set(this.options.disabled.get());
    if (enabled) disabled.delete(id);
    else disabled.add(id);
    this.options.disabled.set([...disabled]);

    if (enabled && plugin.status !== 'active') {
      plugin.status = 'starting';
      this.changed();
      await this.activate(plugin);
    } else if (!enabled && plugin.status !== 'disabled') {
      this.deactivate(plugin, 'disabled', null);
    }
    this.changed();
    return this.list();
  }

  // Erreur non rattrapée du process : si elle vient du code d'un plugin, on le désactive.
  handleUncaught(error: unknown): boolean {
    const stack = error instanceof Error ? (error.stack ?? '') : '';
    const plugin = this.plugins.find(
      (candidate) => candidate.status === 'active' && stack.includes(path.resolve(candidate.folder) + path.sep),
    );
    if (!plugin) return false;
    this.deactivate(plugin, 'crashed', `It crashed and was turned off: ${message(error)}`);
    this.changed();
    return true;
  }

  private discover(): LoadedPlugin[] {
    const plugins: LoadedPlugin[] = [];
    const seen = new Set<string>();
    for (const { dir, builtIn } of this.folders) {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue; // dossier absent : aucun plugin
      }
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        const folder = path.join(dir, entry.name);
        const plugin: LoadedPlugin = { folder, builtIn, manifest: null, status: 'starting', error: null, sections: [], sources: [], module: null, generation: 0 };
        try {
          plugin.manifest = readManifest(folder);
          if (seen.has(plugin.manifest.id)) throw new UserError(`Another plugin already uses the id "${plugin.manifest.id}".`);
          seen.add(plugin.manifest.id);
        } catch (error) {
          plugin.manifest = null;
          plugin.status = 'invalid';
          plugin.error = message(error);
        }
        plugins.push(plugin);
      }
    }
    return plugins;
  }

  private async activate(plugin: LoadedPlugin): Promise<void> {
    const manifest = plugin.manifest!;
    const generation = ++plugin.generation;
    plugin.sections = [];
    plugin.sources = [];
    plugin.error = null;
    try {
      // Rechargement à neuf : un plugin réactivé relit ses fichiers.
      const load = createRequire(manifest.main);
      for (const file of Object.keys(load.cache)) {
        if (file.startsWith(path.resolve(plugin.folder) + path.sep)) delete load.cache[file];
      }
      const exported = load(manifest.main) as unknown;
      const activate =
        typeof exported === 'function' ? exported : (exported as { activate?: unknown } | null)?.activate;
      if (typeof activate !== 'function') throw new Error('its main file does not export an activate(api) function');
      plugin.module = typeof exported === 'object' ? (exported as LoadedPlugin['module']) : null;
      await withTimeout(
        Promise.resolve().then(() => activate(this.api(plugin, generation))),
        this.activateTimeoutMs,
        `it did not start within ${seconds(this.activateTimeoutMs)}`,
      );
      if (plugin.generation === generation) plugin.status = 'active';
    } catch (error) {
      if (plugin.generation === generation) this.deactivate(plugin, 'crashed', `It failed to start and was turned off: ${message(error)}`);
    }
  }

  private deactivate(plugin: LoadedPlugin, status: 'disabled' | 'crashed', error: string | null): void {
    const wasActive = plugin.status === 'active';
    plugin.generation++;
    plugin.status = status;
    plugin.error = error;
    plugin.sections = [];
    plugin.sources = [];
    if (wasActive) {
      try {
        void Promise.resolve(plugin.module?.deactivate?.()).catch(() => {});
      } catch {
        // un plugin qui plante en s'arrêtant est arrêté quand même
      }
    }
    plugin.module = null;
  }

  private api(plugin: LoadedPlugin, generation: number): PluginApi {
    const manifest = plugin.manifest!;
    const current = (): boolean => plugin.generation === generation;
    const define = (kind: 'section' | 'source', definition: { id?: unknown; title?: unknown; icon?: unknown; load?: unknown }): ViewDefinition => {
      if (!definition || typeof definition !== 'object') throw new Error(`register${kind === 'section' ? 'Section' : 'Source'}() needs an object`);
      const id = definition.id;
      if (typeof id !== 'string' || !ID.test(id)) throw new Error(`a ${kind} needs an "id" made of lowercase letters, digits and dashes`);
      const title = text(definition.title, 40);
      if (!title) throw new Error(`the ${kind} "${id}" needs a "title"`);
      if (typeof definition.load !== 'function') throw new Error(`the ${kind} "${id}" needs a load() function`);
      const key = `${manifest.id}/${id}`;
      if ([...plugin.sections, ...plugin.sources].some((existing) => existing.view.key === key)) {
        throw new Error(`the id "${id}" is used twice`);
      }
      const icon = (PLUGIN_ICONS as readonly unknown[]).includes(definition.icon) ? (definition.icon as string) : kind === 'section' ? 'plugin' : 'network';
      return { view: { key, pluginId: manifest.id, pluginName: manifest.name, title, icon }, load: definition.load as Loader };
    };
    const api: PluginApi = {
      apiVersion: PLUGIN_API_VERSION,
      plugin: { id: manifest.id, name: manifest.name, version: manifest.version, dir: plugin.folder },
      registerSection: (definition) => {
        if (!current()) return;
        plugin.sections.push(define('section', definition));
        if (plugin.status === 'active') this.changed();
      },
      registerSource: (definition) => {
        if (!current()) return;
        plugin.sources.push(define('source', definition));
        if (plugin.status === 'active') this.changed();
      },
      fetch: (url, init) => this.options.fetcher(url, init),
      log: (...args) => (this.options.log ?? ((id, ...rest) => console.log(`[plugin ${id}]`, ...rest)))(manifest.id, ...args),
    };
    return Object.freeze(api);
  }

  private changed(): void {
    this.options.onChange?.();
  }
}
