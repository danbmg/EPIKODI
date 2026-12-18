import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../../src/main/database';
import { SettingsStore } from '../../src/main/settings';

describe('SettingsStore', () => {
  let db: Db;
  let settings: SettingsStore;

  beforeEach(() => {
    db = openDatabase(':memory:');
    settings = new SettingsStore(db);
  });

  afterEach(() => db.close());

  it('starts with the defaults and saves changes', () => {
    expect(settings.all()).toEqual({ tmdbApiKey: '' });
    expect(settings.update({ tmdbApiKey: '  abc123 ' })).toEqual({ tmdbApiKey: 'abc123' });
    expect(new SettingsStore(db).get('tmdbApiKey')).toBe('abc123');
  });

  it('refuses unknown settings and invalid values', () => {
    expect(() => settings.update({ color: 'red' })).toThrow('Unknown setting: color');
    expect(() => settings.update({ tmdbApiKey: 42 })).toThrow('must be text');
    expect(() => settings.update({ tmdbApiKey: 'two words' })).toThrow('does not look like');
    expect(() => settings.update(null)).toThrow('Invalid settings');
  });
});
