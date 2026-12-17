import { describe, expect, it } from 'vitest';
import { formatDuration, plural } from '../../src/renderer/library/format';

describe('formatDuration', () => {
  it.each([
    [0, '0:00'],
    [5.9, '0:05'],
    [65, '1:05'],
    [600, '10:00'],
    [3600, '1:00:00'],
    [3725, '1:02:05'],
  ])('formats %s seconds as %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected);
  });

  it('returns an empty string for an unknown duration', () => {
    expect(formatDuration(null)).toBe('');
    expect(formatDuration(Number.NaN)).toBe('');
    expect(formatDuration(-1)).toBe('');
  });
});

describe('plural', () => {
  it('adds an s except for one', () => {
    expect(plural(0, 'video')).toBe('0 videos');
    expect(plural(1, 'video')).toBe('1 video');
    expect(plural(3, 'song')).toBe('3 songs');
  });
});
