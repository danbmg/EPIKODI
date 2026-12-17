import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type Db } from '../../src/main/database';
import { MediaLibrary, titleFromPath } from '../../src/main/library';
import type { ScannedFile } from '../../src/main/scanner';

const file = (p: string, kind: 'video' | 'audio' = 'video', size = 10, mtime = 1000): ScannedFile => ({
  path: p,
  kind,
  size,
  mtime,
});

describe('MediaLibrary', () => {
  let db: Db;
  let library: MediaLibrary;

  beforeEach(() => {
    db = openDatabase(':memory:');
    library = new MediaLibrary(db);
  });

  afterEach(() => db.close());

  it('derives the default title from the file name', () => {
    expect(titleFromPath('/media/Movies/The Matrix (1999).mkv')).toBe('The Matrix (1999)');
  });

  it('adds sources and counts their media by kind', () => {
    const source = library.insertSource('/media');
    library.syncSource(source.id, [file('/media/a.mp4'), file('/media/b.mp3', 'audio'), file('/media/c.mp3', 'audio')]);

    expect(library.listSources()).toEqual([
      expect.objectContaining({ id: source.id, path: '/media', videoCount: 1, audioCount: 2 }),
    ]);
    expect(library.listMedia('video').map((m) => m.title)).toEqual(['a']);
    expect(library.listMedia('audio').map((m) => m.title)).toEqual(['b', 'c']);
  });

  it('adds new files, removes deleted ones and never duplicates on rescan', () => {
    const { id } = library.insertSource('/media');
    expect(library.syncSource(id, [file('/media/a.mp4'), file('/media/b.mp4')], 1)).toEqual({
      added: 2,
      updated: 0,
      removed: 0,
      total: 2,
    });

    // Rescan identique : rien ne bouge.
    expect(library.syncSource(id, [file('/media/a.mp4'), file('/media/b.mp4')], 2)).toEqual({
      added: 0,
      updated: 0,
      removed: 0,
      total: 2,
    });

    // b supprimé, c ajouté.
    expect(library.syncSource(id, [file('/media/a.mp4'), file('/media/c.mp4')], 3)).toEqual({
      added: 1,
      updated: 0,
      removed: 1,
      total: 2,
    });
    expect(library.listMedia('video').map((m) => m.path)).toEqual(['/media/a.mp4', '/media/c.mp4']);
    expect(library.getSource(id)?.lastScanAt).toBe(3);
  });

  it('updates a file whose size or date changed and keeps its id and added date', () => {
    const { id } = library.insertSource('/media');
    library.syncSource(id, [file('/media/a.mp4', 'video', 10, 1000)], 1);
    const before = library.listMedia('video')[0];

    const summary = library.syncSource(id, [file('/media/a.mp4', 'video', 20, 2000)], 2);
    const after = library.listMedia('video')[0];

    expect(summary.updated).toBe(1);
    expect(after).toMatchObject({ id: before.id, size: 20, mtime: 2000, addedAt: 1 });
  });

  it('sends a changed file back to metadata reading', () => {
    const { id } = library.insertSource('/media');
    library.syncSource(id, [file('/media/a.mp3', 'audio')]);
    const item = library.listMedia('audio')[0];
    library.saveMetadata(
      item.id,
      { title: 'Tagged', artist: 'X', album: null, duration: 3, videoCodec: null, audioCodec: 'mp3', width: null, height: null },
      null,
    );
    expect(library.getMedia(item.id)).toMatchObject({ title: 'Tagged', metadataStatus: 'done' });

    library.syncSource(id, [file('/media/a.mp3', 'audio', 99, 5000)]);
    expect(library.getMedia(item.id)).toMatchObject({ title: 'a', metadataStatus: 'pending' });
    expect(library.pendingMetadata(10).map((m) => m.id)).toEqual([item.id]);
  });

  it('keeps the file name as the title of a video even when it has a title tag', () => {
    const { id } = library.insertSource('/media');
    library.syncSource(id, [file('/media/Movie.mkv')]);
    const item = library.listMedia('video')[0];
    library.saveMetadata(
      item.id,
      { title: 'encoder junk', artist: null, album: null, duration: 60, videoCodec: 'h264', audioCodec: null, width: 640, height: 360 },
      '/thumbs/1.jpg',
    );
    expect(library.getMedia(item.id)).toMatchObject({ title: 'Movie', duration: 60, thumbnail: '/thumbs/1.jpg' });
  });

  it('saves the playback position and resets it when the file changes', () => {
    const { id } = library.insertSource('/media');
    library.syncSource(id, [file('/media/a.mp4')]);
    const item = library.listMedia('video')[0];
    expect(item).toMatchObject({ position: 0, lastPlayedAt: null });

    library.savePosition(item.id, 754.5, 42);
    expect(library.getMedia(item.id)).toMatchObject({ position: 754.5, lastPlayedAt: 42 });

    library.syncSource(id, [file('/media/a.mp4', 'video', 99, 5000)]);
    expect(library.getMedia(item.id)?.position).toBe(0);
  });

  it('removes the media of a deleted source', () => {
    const { id } = library.insertSource('/media');
    library.syncSource(id, [file('/media/a.mp4')]);

    expect(library.deleteSource(id)).toBe(true);
    expect(library.listSources()).toEqual([]);
    expect(library.listMedia('video')).toEqual([]);
    expect(library.deleteSource(id)).toBe(false);
  });

  it('keeps sources and media after the database is reopened', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-db-'));
    const dbFile = path.join(dir, 'library.db');
    try {
      const first = openDatabase(dbFile);
      const firstLibrary = new MediaLibrary(first);
      const { id } = firstLibrary.insertSource('/media');
      firstLibrary.syncSource(id, [file('/media/a.mp4'), file('/media/b.mp3', 'audio')]);
      first.close();

      const second = openDatabase(dbFile);
      const secondLibrary = new MediaLibrary(second);
      expect(secondLibrary.listSources()).toEqual([expect.objectContaining({ path: '/media', videoCount: 1, audioCount: 1 })]);
      expect(secondLibrary.listMedia('audio').map((m) => m.path)).toEqual(['/media/b.mp3']);
      second.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
