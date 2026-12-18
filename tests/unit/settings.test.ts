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
    expect(settings.all()).toEqual({ tmdbApiKey: '', disabledPlugins: [], theme: 'dark' });
    expect(settings.update({ tmdbApiKey: '  abc123 ' })).toEqual({ tmdbApiKey: 'abc123', disabledPlugins: [], theme: 'dark' });
    expect(new SettingsStore(db).get('tmdbApiKey')).toBe('abc123');
  });

  it('refuses unknown settings and invalid values', () => {
    expect(() => settings.update({ color: 'red' })).toThrow('Unknown setting: color');
    expect(() => settings.update({ tmdbApiKey: 42 })).toThrow('must be text');
    expect(() => settings.update({ tmdbApiKey: 'two words' })).toThrow('does not look like');
    expect(() => settings.update(null)).toThrow('Invalid settings');
    expect(() => settings.update({ disabledPlugins: 'radio' })).toThrow('disabled plugins is invalid');
    expect(() => settings.update({ disabledPlugins: [1] })).toThrow('disabled plugins is invalid');
    expect(() => settings.update({ theme: '../evil' })).toThrow('Unknown theme.');
    expect(settings.update({ theme: 'light' }).theme).toBe('light');
  });

  it('keeps the list of disabled plugins without duplicates', () => {
    expect(settings.update({ disabledPlugins: ['radio', 'radio', 'tv'] }).disabledPlugins).toEqual(['radio', 'tv']);
    expect(new SettingsStore(db).get('disabledPlugins')).toEqual(['radio', 'tv']);
  });
});
