import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { openDatabase, type Db } from '../../src/main/database';
import { MediaLibrary } from '../../src/main/library';
import { cleanTypedPath, findOverlap, looksLikeNetworkPath, SourceManager } from '../../src/main/sources';
import { makeTree, removeTree, writeFile } from './helpers';

describe('findOverlap', () => {
  it('accepts unrelated folders, including ones sharing a name prefix', () => {
    expect(findOverlap('/media/movies', ['/media/music'])).toBeNull();
    expect(findOverlap('/media/movies2', ['/media/movies'])).toBeNull();
  });

  it('rejects the same folder, a sub-folder or a parent folder of a source', () => {
    expect(findOverlap('/media', ['/media'])).toMatch(/already in your library/);
    expect(findOverlap('/media/movies', ['/media'])).toMatch(/already included/);
    expect(findOverlap('/media', ['/media/movies'])).toMatch(/contains the existing source/);
  });
});

describe('network paths', () => {
  it('recognizes network shares by their path', () => {
    expect(looksLikeNetworkPath('\\\\nas\\movies')).toBe(true);
    expect(looksLikeNetworkPath('//nas/movies')).toBe(true);
    expect(looksLikeNetworkPath('/run/user/1000/gvfs/smb-share:server=nas,share=movies')).toBe(true);
    expect(looksLikeNetworkPath('/home/me/Videos')).toBe(false);
  });

  it('only accepts full paths when a folder is typed', () => {
    expect(cleanTypedPath('  /mnt/nas/movies ')).toBe('/mnt/nas/movies');
    expect(cleanTypedPath('//nas/movies')).toBe('//nas/movies');
    expect(() => cleanTypedPath('movies')).toThrow('Enter a full path');
    expect(() => cleanTypedPath('')).toThrow('Enter the path');
    expect(() => cleanTypedPath('smb://nas/movies')).toThrow('must be mounted first');
  });
});

describe('SourceManager', () => {
  let root = '';
  let db: Db;
  let library: MediaLibrary;
  let onChange: ReturnType<typeof vi.fn>;
  let manager: SourceManager;

  beforeEach(() => {
    root = makeTree({ 'movies/a.mp4': '1', 'movies/b.mkv': '1', 'music/c.mp3': '1', 'music/cover.png': '1' });
    db = openDatabase(':memory:');
    library = new MediaLibrary(db);
    onChange = vi.fn();
    manager = new SourceManager(library, onChange);
  });

  afterEach(() => {
    db.close();
    removeTree(root);
  });

  it('adds a folder and stores the media it contains', async () => {
    const { source, summary } = await manager.add(root);

    expect(summary).toEqual({ added: 3, updated: 0, removed: 0, total: 3 });
    expect(source).toMatchObject({ path: root, videoCount: 2, audioCount: 1 });
    expect(source.lastScanAt).not.toBeNull();
    expect(onChange).toHaveBeenCalled();
  });

  it('rescans: picks up new files and drops deleted ones', async () => {
    const { source } = await manager.add(root);
    writeFile(root, 'movies/new.webm');
    fs.rmSync(path.join(root, 'movies/a.mp4'));

    const summary = await manager.rescan(source.id);

    expect(summary).toMatchObject({ added: 1, removed: 1, total: 3 });
    expect(library.listMedia('video').map((m) => path.basename(m.path)).sort()).toEqual(['b.mkv', 'new.webm']);
  });

  it('refuses a folder that overlaps an existing source', async () => {
    await manager.add(path.join(root, 'movies'));
    await expect(manager.add(root)).rejects.toThrow(/contains the existing source/);
    await expect(manager.add(path.join(root, 'movies'))).rejects.toThrow(/already in your library/);
    expect(library.listSources()).toHaveLength(1);
  });

  it('refuses a folder that does not exist', async () => {
    await expect(manager.add(path.join(root, 'nope'))).rejects.toThrow(/Folder not found/);
    expect(library.listSources()).toEqual([]);
  });

  it('keeps known media when the folder of a source disappears', async () => {
    const folder = path.join(root, 'music');
    const { source } = await manager.add(folder);
    fs.renameSync(folder, path.join(root, 'music-moved'));

    await expect(manager.rescan(source.id)).rejects.toThrow(/Folder not found/);
    expect(library.listMedia('audio')).toHaveLength(1);
  });

  it('removes a source and its media', async () => {
    const { source } = await manager.add(root);
    manager.remove(source.id);

    expect(library.listSources()).toEqual([]);
    expect(library.listMedia('video')).toEqual([]);
    expect(() => manager.remove(source.id)).toThrow(/no longer exists/);
  });

  it('refuses to scan the same source twice at once', async () => {
    const { source } = await manager.add(root);
    const first = manager.rescan(source.id);
    await expect(manager.rescan(source.id)).rejects.toThrow(/already being scanned/);
    await first;
  });

  it('marks a source on a network share', async () => {
    const networked = new SourceManager(library, onChange, { isNetwork: async () => true });
    const { source } = await networked.add(path.join(root, 'movies'));
    expect(source.network).toBe(true);
  });

  it('remembers why the last scan failed, and forgets it after a good scan', async () => {
    const folder = path.join(root, 'music');
    const { source } = await manager.add(folder);
    expect(source.lastError).toBeNull();
    fs.renameSync(folder, path.join(root, 'music-moved'));
    await expect(manager.rescan(source.id)).rejects.toThrow(/Folder not found/);
    expect(library.getSource(source.id)?.lastError).toMatch(/Folder not found/);

    fs.renameSync(path.join(root, 'music-moved'), folder);
    await manager.rescan(source.id);
    expect(library.getSource(source.id)?.lastError).toBeNull();
  });

  it('gives up on a folder that does not answer, without blocking', async () => {
    const { source } = await manager.add(root);
    let answer: (value: boolean) => void = () => {};
    const frozen = new SourceManager(library, onChange, {
      isDirectory: () => new Promise((resolve) => (answer = resolve)), // partage figé : ne répond jamais
      accessTimeoutMs: 50,
    });
    const started = Date.now();
    await expect(frozen.rescan(source.id)).rejects.toThrow(/cannot be reached: it did not answer in time/);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(library.getSource(source.id)?.lastError).toMatch(/cannot be reached/);
    expect(library.listMedia('video')).toHaveLength(2); // médias conservés
    answer(true);
  });
});
