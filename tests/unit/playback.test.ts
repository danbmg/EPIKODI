import { describe, expect, it } from 'vitest';
import { describePlaybackError, describeStreamError, describeUnsupportedVideo, resumePoint } from '../../src/renderer/player/playback';

describe('resumePoint', () => {
  it('offers to resume in the middle of a video', () => {
    expect(resumePoint(754.2, 3600)).toBe(754.2);
    expect(resumePoint(60, null)).toBe(60);
  });

  it('starts over when the video was barely started or almost finished', () => {
    expect(resumePoint(0, 3600)).toBeNull();
    expect(resumePoint(4.9, 3600)).toBeNull();
    expect(resumePoint(3597, 3600)).toBeNull();
    expect(resumePoint(Number.NaN, 3600)).toBeNull();
  });
});

describe('playback error messages', () => {
  const item = {
    title: 'Movie',
    path: '/media/Movie.mkv',
    videoCodec: 'hevc',
    audioCodec: 'aac',
    metadataStatus: 'done' as const,
  };

  it('names the format when it is not supported', () => {
    expect(describePlaybackError(item, 4, false)).toBe('“Movie” cannot be played: this format (MKV, hevc / aac) is not supported.');
    expect(describeUnsupportedVideo(item)).toBe('“Movie” cannot be played: its video codec (hevc) is not supported.');
  });

  it('explains a decoding error, a corrupted file and a missing file', () => {
    expect(describePlaybackError(item, 3, false)).toMatch(/could not be decoded \(MKV, hevc \/ aac\)/);
    expect(describePlaybackError({ ...item, metadataStatus: 'error' }, 4, false)).toMatch(/unreadable or corrupted/);
    expect(describePlaybackError(item, 4, true)).toMatch(/could not be found/);
    expect(describePlaybackError(item, 2, false)).toMatch(/could not be read/);
  });
});

describe('describeStreamError', () => {
  it('explains why a remote episode or stream cannot be played', () => {
    expect(describeStreamError('Ep 1', 2)).toBe('“Ep 1” could not be downloaded. Check your internet connection and try again.');
    expect(describeStreamError('Ep 1', 3)).toMatch(/could not be decoded/);
    expect(describeStreamError('Ep 1', 4)).toBe('“Ep 1” cannot be played: the address is unreachable or its format is not supported.');
  });
});
