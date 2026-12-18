import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../../src/main/database';
import { cleanStreamUrl, describeNetworkError, StreamStore, streamKind, streamTitle } from '../../src/main/streams';
import type { Fetcher } from '../../src/main/podcasts';

describe('stream helpers', () => {
  it('guesses audio or video from the content type, then the extension', () => {
    expect(streamKind('application/vnd.apple.mpegurl', 'https://x.com/live.m3u8')).toBe('video');
    expect(streamKind('audio/mpeg', 'https://x.com/radio')).toBe('audio');
    expect(streamKind('application/ogg', 'https://x.com/radio')).toBe('audio');
    expect(streamKind('video/mp4; codecs="avc1"', 'https://x.com/a')).toBe('video');
    expect(streamKind('application/octet-stream', 'https://x.com/song.flac')).toBe('audio');
    expect(streamKind(null, 'https://x.com/clip')).toBe('video');
  });

  it('names a stream after the station, the file or the server', () => {
    expect(streamTitle('https://radio.example.com/stream', ' Jazz FM ')).toBe('Jazz FM');
    expect(streamTitle('https://cdn.example.com/videos/Big%20Buck%20Bunny.mp4', null)).toBe('Big Buck Bunny');
    expect(streamTitle('https://live.example.com/hls/index.m3u8', null)).toBe('live.example.com');
  });

  it('explains network errors from Chromium and from Node', () => {
    expect(describeNetworkError(new Error('net::ERR_CONNECTION_REFUSED'))).toBe('the connection was refused');
    expect(describeNetworkError(new Error('net::ERR_NAME_NOT_RESOLVED'))).toBe('the server could not be found');
    expect(describeNetworkError(new Error('net::ERR_INTERNET_DISCONNECTED'))).toBe('you are offline');
    expect(describeNetworkError(new Error('net::ERR_CERT_DATE_INVALID'))).toMatch(/invalid certificate/);
    expect(describeNetworkError(Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } }))).toBe('the server could not be found');
    expect(describeNetworkError(new Error('something else'))).toBe('something else');
  });

  it('only accepts http and https addresses', () => {
    expect(cleanStreamUrl(' https://example.com/live.m3u8 ')).toBe('https://example.com/live.m3u8');
    expect(() => cleanStreamUrl('rtmp://example.com/live')).toThrow('Only http');
    expect(() => cleanStreamUrl('live.m3u8')).toThrow('not a valid address');
  });
});

describe('StreamStore', () => {
  let db: Db;
  let answers: Record<string, Response | Error>;
  let cancelled: string[];
  let streams: StreamStore;

  const fetcher: Fetcher = async (url) => {
    const answer = answers[url];
    if (answer instanceof Error) throw answer;
    return answer ?? new Response('missing', { status: 404 });
  };

  // Réponse "infinie" comme une radio : on vérifie que le corps est abandonné.
  function endless(url: string, headers: Record<string, string>): Response {
    const body = new ReadableStream({
      pull: (controller) => controller.enqueue(new Uint8Array(1024)),
      cancel: () => void cancelled.push(url),
    });
    return new Response(body, { headers });
  }

  beforeEach(() => {
    db = openDatabase(':memory:');
    cancelled = [];
    streams = new StreamStore(db, fetcher);
    answers = {
      'https://radio.example.com/live': endless('https://radio.example.com/live', { 'content-type': 'audio/mpeg', 'icy-name': 'Jazz FM' }),
      'https://tv.example.com/index.m3u8': new Response('#EXTM3U', { headers: { 'content-type': 'application/vnd.apple.mpegurl' } }),
    };
  });

  afterEach(() => db.close());

  it('checks a stream, then keeps it in the recent streams', async () => {
    const radio = await streams.open('https://radio.example.com/live', 10);
    expect(radio).toMatchObject({ title: 'Jazz FM', kind: 'audio', addedAt: 10, lastPlayedAt: 10 });
    expect(cancelled).toEqual(['https://radio.example.com/live']);
    const tv = await streams.open('https://tv.example.com/index.m3u8', 20);
    expect(tv).toMatchObject({ title: 'tv.example.com', kind: 'video' });

    answers['https://radio.example.com/live'] = endless('https://radio.example.com/live', { 'content-type': 'audio/mpeg' });
    const again = await streams.open('https://radio.example.com/live', 30);
    expect(again.id).toBe(radio.id); // pas de doublon
    expect(streams.list().map((s) => s.url)).toEqual(['https://radio.example.com/live', 'https://tv.example.com/index.m3u8']);

    streams.remove(radio.id);
    expect(streams.list()).toHaveLength(1);
  });

  it('explains why a stream cannot be opened', async () => {
    answers['https://down.example.com/'] = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    await expect(streams.open('https://down.example.com/')).rejects.toThrow('Could not open the stream: the connection was refused.');
    await expect(streams.open('https://nowhere.example.com/x')).rejects.toThrow('the server answered 404');
    expect(streams.list()).toEqual([]);
  });
});
