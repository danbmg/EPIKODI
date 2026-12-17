import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { contentType, fileResponse, parseRange } from '../../src/main/fileResponse';
import { makeTree, removeTree } from './helpers';

describe('parseRange', () => {
  it('returns null (whole file) without a valid header', () => {
    expect(parseRange(null, 100)).toBeNull();
    expect(parseRange('bytes=-', 100)).toBeNull();
    expect(parseRange('items=0-5', 100)).toBeNull();
  });

  it('reads start-end, open-ended and suffix ranges', () => {
    expect(parseRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 });
    expect(parseRange('bytes=50-', 100)).toEqual({ start: 50, end: 99 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-500', 100)).toEqual({ start: 0, end: 99 });
  });

  it('clamps the end to the file size and rejects ranges outside the file', () => {
    expect(parseRange('bytes=90-1000', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=100-', 100)).toBe('unsatisfiable');
    expect(parseRange('bytes=20-10', 100)).toBe('unsatisfiable');
    expect(parseRange('bytes=-0', 100)).toBe('unsatisfiable');
  });
});

describe('contentType', () => {
  it('maps common media extensions', () => {
    expect(contentType('/a/movie.MP4')).toBe('video/mp4');
    expect(contentType('/a/song.mp3')).toBe('audio/mpeg');
    expect(contentType('/a/unknown.xyz')).toBe('application/octet-stream');
  });
});

describe('fileResponse', () => {
  let root = '';
  let file = '';

  beforeAll(() => {
    root = makeTree({ 'clip.mp4': '0123456789', 'empty.mp3': '' });
    file = path.join(root, 'clip.mp4');
  });

  afterAll(() => removeTree(root));

  it('serves the whole file', async () => {
    const response = await fileResponse(file, null);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('video/mp4');
    expect(response.headers.get('Accept-Ranges')).toBe('bytes');
    expect(response.headers.get('Content-Length')).toBe('10');
    expect(await response.text()).toBe('0123456789');
  });

  it('serves a byte range with 206 Partial Content', async () => {
    const response = await fileResponse(file, 'bytes=2-5');
    expect(response.status).toBe(206);
    expect(response.headers.get('Content-Range')).toBe('bytes 2-5/10');
    expect(response.headers.get('Content-Length')).toBe('4');
    expect(await response.text()).toBe('2345');
  });

  it('answers 416 to a range outside the file', async () => {
    const response = await fileResponse(file, 'bytes=50-');
    expect(response.status).toBe(416);
    expect(response.headers.get('Content-Range')).toBe('bytes */10');
  });

  it('answers 404 for a missing file or a folder', async () => {
    expect((await fileResponse(path.join(root, 'nope.mp4'), null)).status).toBe(404);
    expect((await fileResponse(root, null)).status).toBe(404);
  });

  it('serves an empty file', async () => {
    const response = await fileResponse(path.join(root, 'empty.mp3'), null);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('');
  });
});
