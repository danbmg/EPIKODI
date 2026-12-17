import { describe, expect, it } from 'vitest';
import { parseProbe, thumbnailTime } from '../../src/main/metadata';

describe('parseProbe', () => {
  it('reads duration, codecs and resolution of a video', () => {
    const metadata = parseProbe({
      format: { duration: '125.5' },
      streams: [
        { codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080 },
        { codec_type: 'audio', codec_name: 'aac' },
      ],
    });
    expect(metadata).toEqual({
      title: null,
      artist: null,
      album: null,
      duration: 125.5,
      videoCodec: 'h264',
      audioCodec: 'aac',
      width: 1920,
      height: 1080,
    });
  });

  it('reads tags whatever their case, from the container or the stream', () => {
    expect(parseProbe({ format: { tags: { TITLE: 'Song', ARTIST: 'Band', ALBUM: 'Record' } } })).toMatchObject({
      title: 'Song',
      artist: 'Band',
      album: 'Record',
    });
    // Ogg / Opus : les tags sont sur le flux audio.
    expect(parseProbe({ streams: [{ codec_type: 'audio', codec_name: 'opus', tags: { title: 'Opus song' } }] })).toMatchObject({
      title: 'Opus song',
      audioCodec: 'opus',
    });
  });

  it('falls back to the album artist and ignores empty tags', () => {
    expect(parseProbe({ format: { tags: { title: '  ', album_artist: 'Various' } } })).toMatchObject({
      title: null,
      artist: 'Various',
    });
  });

  it('ignores album art, which ffprobe reports as a video stream', () => {
    const metadata = parseProbe({
      streams: [
        { codec_type: 'audio', codec_name: 'mp3' },
        { codec_type: 'video', codec_name: 'mjpeg', width: 500, height: 500, disposition: { attached_pic: 1 } },
      ],
    });
    expect(metadata).toMatchObject({ videoCodec: null, width: null, height: null, audioCodec: 'mp3' });
  });

  it('uses the longest stream when the container has no duration', () => {
    expect(parseProbe({ streams: [{ duration: '3.5' }, { duration: '4.25' }] }).duration).toBe(4.25);
    expect(parseProbe({ format: { duration: 'N/A' } }).duration).toBeNull();
  });
});

describe('thumbnailTime', () => {
  it('takes 10% of the duration, capped at 30 seconds', () => {
    expect(thumbnailTime(20)).toBe(2);
    expect(thumbnailTime(3600)).toBe(30);
    expect(thumbnailTime(null)).toBe(0);
  });
});
