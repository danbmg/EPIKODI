import type { Db } from './database';
import { UserError } from './errors';
import type { Settings } from '../shared/media';

const DEFAULTS: Settings = {
  tmdbApiKey: '',
  disabledPlugins: [],
  theme: 'dark',
};

type Validators = { [K in keyof Settings]: (value: unknown) => Settings[K] };

const VALIDATORS: Validators = {
  tmdbApiKey: (value) => {
    if (typeof value !== 'string') throw new UserError('The API key must be text.');
    const key = value.trim();
    if (key.length > 1000 || /\s/.test(key)) throw new UserError('This does not look like a TheMovieDB API key.');
    return key;
  },
  disabledPlugins: (value) => {
    if (!Array.isArray(value) || value.length > 500 || value.some((id) => typeof id !== 'string' || id.length > 100)) {
      throw new UserError('The list of disabled plugins is invalid.');
    }
    return [...new Set(value as string[])];
  },
  theme: (value) => {
    if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]{0,49}$/.test(value)) throw new UserError('Unknown theme.');
    return value;
  },
};

// Réglages de l'utilisateur, enregistrés dans la base (jamais dans le dépôt).
export class SettingsStore {
  constructor(private readonly db: Db) {}

  all(): Settings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
    const settings: Settings = { ...DEFAULTS };
    for (const { key, value } of rows) {
      if (key in DEFAULTS) (settings as unknown as Record<string, unknown>)[key] = JSON.parse(value);
    }
    return settings;
  }

  get<K extends keyof Settings>(key: K): Settings[K] {
    return this.all()[key];
  }

  // Met à jour les réglages donnés (les clés inconnues sont refusées).
  update(changes: unknown): Settings {
    if (!changes || typeof changes !== 'object') throw new UserError('Invalid settings.');
    const upsert = this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');
    const entries = Object.entries(changes).map(([key, value]) => {
      if (!(key in VALIDATORS)) throw new UserError(`Unknown setting: ${key}`);
      return [key, VALIDATORS[key as keyof Settings](value)] as const;
    });
    this.db.transaction(() => entries.forEach(([key, value]) => upsert.run(key, JSON.stringify(value))))();
    return this.all();
  }
}
