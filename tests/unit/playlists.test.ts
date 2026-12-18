import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../../src/main/database';
import { MediaLibrary } from '../../src/main/library';
import { cleanPlaylistName, PlaylistStore } from '../../src/main/playlists';

describe('PlaylistStore', () => {
  let db: Db;
  let library: MediaLibrary;
  let playlists: PlaylistStore;
  let ids: Record<string, number>;

  beforeEach(() => {
    db = openDatabase(':memory:');
    library = new MediaLibrary(db);
    playlists = new PlaylistStore(db);
    const source = library.insertSource('/music');
    library.syncSource(source.id, ['a', 'b', 'c'].map((name) => ({ path: `/music/${name}.mp3`, kind: 'audio' as const, size: 1, mtime: 1 })));
    ids = Object.fromEntries(library.listMedia('audio').map((item) => [item.title, item.id]));
    db.prepare('UPDATE media SET duration = 60').run();
  });

  afterEach(() => db.close());

  const titles = (id: number) => playlists.entries(id).map((entry) => entry.item.title);

  it('creates, renames and deletes playlists', () => {
    const road = playlists.create('  Road   trip ', 1);
    expect(road).toEqual({ id: road.id, name: 'Road trip', createdAt: 1, itemCount: 0, duration: 0 });
    playlists.create('Chill');
    expect(playlists.list().map((p) => p.name)).toEqual(['Chill', 'Road trip']);

    expect(playlists.rename(road.id, 'Summer').name).toBe('Summer');
    playlists.delete(road.id);
    expect(playlists.list().map((p) => p.name)).toEqual(['Chill']);
    expect(() => playlists.delete(road.id)).toThrow('no longer exists');
  });

  it('refuses empty, too long or duplicate names', () => {
    playlists.create('Chill');
    expect(() => playlists.create('   ')).toThrow('cannot be empty');
    expect(() => playlists.create('x'.repeat(101))).toThrow('too long');
    expect(() => playlists.create('chill')).toThrow('already exists');
    expect(() => cleanPlaylistName(42)).toThrow('missing');
    const other = playlists.create('Other');
    expect(() => playlists.rename(other.id, 'CHILL')).toThrow('already exists');
    expect(playlists.rename(other.id, 'other').name).toBe('other'); // même playlist : autorisé
  });

  it('keeps items in order, with duplicates, and counts them', () => {
    const { id } = playlists.create('Mix');
    expect(playlists.add(id, [ids.b, ids.a, ids.b, 9999])).toBe(3);
    playlists.add(id, [ids.c]);
    expect(titles(id)).toEqual(['b', 'a', 'b', 'c']);
    expect(playlists.get(id)).toMatchObject({ itemCount: 4, duration: 240 });
  });

  it('removes and moves entries', () => {
    const { id } = playlists.create('Mix');
    playlists.add(id, [ids.a, ids.b, ids.c]);
    const [a, , c] = playlists.entries(id);
    playlists.moveEntry(id, c.entryId, 0);
    expect(titles(id)).toEqual(['c', 'a', 'b']);
    playlists.moveEntry(id, c.entryId, 10);
    expect(titles(id)).toEqual(['a', 'b', 'c']);
    playlists.removeEntry(id, a.entryId);
    expect(titles(id)).toEqual(['b', 'c']);
  });

  it('drops the songs that leave the library', () => {
    const { id } = playlists.create('Mix');
    playlists.add(id, [ids.a, ids.b]);
    library.syncSource(library.listSources()[0].id, [{ path: '/music/b.mp3', kind: 'audio', size: 1, mtime: 1 }]);
    expect(titles(id)).toEqual(['b']);
  });

  it('refuses to use a playlist that does not exist', () => {
    expect(() => playlists.entries(42)).toThrow('no longer exists');
    expect(() => playlists.add(42, [ids.a])).toThrow('no longer exists');
    expect(() => playlists.rename(42, 'x')).toThrow('no longer exists');
  });
});
