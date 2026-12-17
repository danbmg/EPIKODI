import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { openDatabase, type Db } from '../../src/main/database';
import { FFMPEG_PATH, FFPROBE_PATH } from '../../src/main/ffmpegPaths';
import { MetadataIndexer } from '../../src/main/indexer';
import { MediaLibrary } from '../../src/main/library';
import { createMediaTools, type MediaTools } from '../../src/main/metadata';
import { SourceManager } from '../../src/main/sources';
import { makeTree, removeTree } from './helpers';
import { makeSampleMedia } from '../fixtures/sampleMedia';

describe('MetadataIndexer with ffprobe / ffmpeg', () => {
  let root = '';
  let thumbnails = '';
  let db: Db;
  let library: MediaLibrary;
  let indexer: MetadataIndexer;

  beforeAll(async () => {
    root = makeTree({});
    const media = path.join(root, 'media');
    fs.mkdirSync(media);
    makeSampleMedia(media);
    thumbnails = path.join(root, 'thumbnails');

    db = openDatabase(':memory:');
    library = new MediaLibrary(db);
    indexer = new MetadataIndexer(library, createMediaTools(FFMPEG_PATH, FFPROBE_PATH), thumbnails);
    await new SourceManager(library).add(media);
    await indexer.schedule();
  }, 60_000);

  afterAll(() => {
    db.close();
    removeTree(root);
  });

  const byName = (kind: 'video' | 'audio', name: string) =>
    library.listMedia(kind).find((item) => path.basename(item.path) === name);

  it('reads duration, codec and resolution of a video', () => {
    expect(byName('video', 'clip.mp4')).toMatchObject({
      metadataStatus: 'done',
      videoCodec: 'h264',
      audioCodec: 'aac',
      width: 320,
      height: 240,
      title: 'clip',
    });
    expect(byName('video', 'clip.mp4')?.duration).toBeCloseTo(2, 0);
  });

  it('generates a JPEG thumbnail for the video and caches it on disk', () => {
    const { thumbnail } = byName('video', 'clip.mp4')!;
    expect(thumbnail).toBe(path.join(thumbnails, `${byName('video', 'clip.mp4')!.id}.jpg`));
    const bytes = fs.readFileSync(thumbnail!);
    expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]); // signature JPEG
  });

  it('reads title, artist, album and duration of an audio file and ignores its cover', () => {
    const song = byName('audio', 'song.mp3');
    expect(song).toMatchObject({
      metadataStatus: 'done',
      title: 'Test Song',
      artist: 'Test Artist',
      album: 'Test Album',
      audioCodec: 'mp3',
      videoCodec: null,
      thumbnail: null,
    });
    expect(song?.duration).toBeCloseTo(3, 0);
  });

  it('marks corrupted and empty files as errors without stopping the scan', () => {
    for (const name of ['corrupt.mp4', 'empty.mkv']) {
      const item = byName('video', name);
      expect(item?.metadataStatus).toBe('error');
      expect(item?.metadataError).toBeTruthy();
      expect(item?.thumbnail).toBeNull();
    }
    expect(library.pendingMetadata(10)).toEqual([]);
  });

  it('deletes the thumbnail of media that left the library', async () => {
    const clip = byName('video', 'clip.mp4')!;
    library.deleteSource(clip.sourceId);
    await indexer.schedule();
    expect(fs.existsSync(clip.thumbnail!)).toBe(false);
  });
});

describe('MetadataIndexer error handling', () => {
  let root = '';
  let db: Db;
  let library: MediaLibrary;

  beforeEach(async () => {
    root = makeTree({ 'a.mp4': 'x', 'b.mp4': 'x', 'c.mp3': 'x' });
    db = openDatabase(':memory:');
    library = new MediaLibrary(db);
    await new SourceManager(library).add(root);
  });

  afterEach(() => {
    db.close();
    removeTree(root);
  });

  const videoProbe = { format: { duration: '10' }, streams: [{ codec_type: 'video', codec_name: 'h264', width: 2, height: 2 }] };

  it('keeps the metadata when only the thumbnail fails', async () => {
    const tools: MediaTools = {
      probe: async () => videoProbe,
      thumbnail: async () => {
        throw new Error('no frame');
      },
    };
    await new MetadataIndexer(library, tools, path.join(root, 'thumbs')).schedule();

    for (const item of library.listMedia('video')) {
      expect(item).toMatchObject({ metadataStatus: 'done', videoCodec: 'h264', duration: 10, thumbnail: null });
    }
  });

  it('isolates a failing file and notifies after processing', async () => {
    const onChange = vi.fn();
    const tools: MediaTools = {
      probe: async (file) => {
        if (file.endsWith('b.mp4')) throw new Error('Invalid data found when processing input');
        return videoProbe;
      },
      thumbnail: async (_file, output) => fs.writeFileSync(output, 'jpg'),
    };
    await new MetadataIndexer(library, tools, path.join(root, 'thumbs'), onChange).schedule();

    const status = Object.fromEntries(library.listMedia('video').map((m) => [path.basename(m.path), m.metadataStatus]));
    expect(status).toEqual({ 'a.mp4': 'done', 'b.mp4': 'error' });
    expect(library.listMedia('audio')[0].metadataStatus).toBe('done');
    expect(onChange).toHaveBeenCalled();
  });

  it('processes files added while a pass is running, each only once', async () => {
    const probe = vi.fn(async () => videoProbe);
    const tools: MediaTools = { probe, thumbnail: async (_file, output) => fs.writeFileSync(output, 'jpg') };
    const indexer = new MetadataIndexer(library, tools, path.join(root, 'thumbs'));

    const first = indexer.schedule();
    fs.writeFileSync(path.join(root, 'd.mp4'), 'x');
    await new SourceManager(library).rescan(library.listSources()[0].id);
    void indexer.schedule();
    await first;
    await indexer.idle();

    expect(library.pendingMetadata(10)).toEqual([]);
    expect(probe).toHaveBeenCalledTimes(4);
  });
});
