import { afterEach, describe, expect, it } from 'vitest';
import path from 'node:path';
import { classifyFile } from '../../src/main/mediaTypes';
import { scanFolder } from '../../src/main/scanner';
import { makeTree, removeTree } from './helpers';

describe('classifyFile', () => {
  it.each([
    ['movie.mp4', 'video'],
    ['clip.MKV', 'video'],
    ['show.webm', 'video'],
    ['song.mp3', 'audio'],
    ['track.FLAC', 'audio'],
    ['voice.m4a', 'audio'],
    ['cover.jpg', 'other'],
    ['notes.txt', 'other'],
    ['README', 'other'],
  ])('classifies %s as %s', (file, expected) => {
    expect(classifyFile(file)).toBe(expected);
  });
});

describe('scanFolder', () => {
  let root = '';
  afterEach(() => removeTree(root));

  it('finds media files recursively and ignores other files', async () => {
    root = makeTree({
      'a.mp4': '1234',
      'music/b.mp3': '12',
      'music/album/c.flac': '1',
      'music/album/cover.jpg': '1',
      'docs/notes.txt': '1',
    });
    const files = await scanFolder(root);
    const byName = Object.fromEntries(files.map((f) => [path.relative(root, f.path), f]));

    expect(Object.keys(byName).sort()).toEqual(['a.mp4', 'music/album/c.flac', 'music/b.mp3']);
    expect(byName['a.mp4']).toMatchObject({ kind: 'video', size: 4 });
    expect(byName['music/b.mp3']).toMatchObject({ kind: 'audio', size: 2 });
    expect(byName['a.mp4'].mtime).toBeGreaterThan(0);
  });

  it('skips hidden files and folders', async () => {
    root = makeTree({ '.hidden.mp4': '1', '.cache/d.mp4': '1', 'visible.mp4': '1' });
    const files = await scanFolder(root);
    expect(files.map((f) => path.basename(f.path))).toEqual(['visible.mp4']);
  });

  it('returns an empty list for an empty folder', async () => {
    root = makeTree({});
    expect(await scanFolder(root)).toEqual([]);
  });

  it('fails when the root folder does not exist', async () => {
    root = makeTree({});
    await expect(scanFolder(path.join(root, 'missing'))).rejects.toThrow();
  });
});
