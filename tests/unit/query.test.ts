import { describe, expect, it } from 'vitest';
import { applyQuery, normalize, type LibraryQuery } from '../../src/renderer/library/query';
import type { MediaItem } from '../../src/shared/media';

let nextId = 1;
function item(title: string, addedAt: number, duration: number | null): MediaItem {
  return {
    id: nextId++,
    sourceId: 1,
    path: `/media/${title}`,
    kind: 'video',
    title,
    size: 1,
    mtime: 1,
    addedAt,
    duration,
    artist: null,
    album: null,
    videoCodec: null,
    audioCodec: null,
    width: null,
    height: null,
    thumbnail: null,
    metadataStatus: duration === null ? 'pending' : 'done',
    metadataError: null,
    position: 0,
    lastPlayedAt: null,
  };
}

const items = [
  item('Episode 10', 3, 600),
  item('Épisode spécial', 1, 1200),
  item('episode 2', 2, null),
  item('Avatar', 4, 9000),
];

const titles = (query: Partial<LibraryQuery>) =>
  applyQuery(items, { search: '', sort: 'name', direction: 'asc', ...query }).map((i) => i.title);

describe('normalize', () => {
  it('ignores case, accents and surrounding spaces', () => {
    expect(normalize('  Épisode SPÉCIAL ')).toBe('episode special');
  });
});

describe('applyQuery', () => {
  it('sorts by name naturally (2 before 10) and case-insensitively', () => {
    expect(titles({})).toEqual(['Avatar', 'episode 2', 'Episode 10', 'Épisode spécial']);
    expect(titles({ direction: 'desc' })).toEqual(['Épisode spécial', 'Episode 10', 'episode 2', 'Avatar']);
  });

  it('sorts by date added', () => {
    expect(titles({ sort: 'added' })).toEqual(['Épisode spécial', 'episode 2', 'Episode 10', 'Avatar']);
    expect(titles({ sort: 'added', direction: 'desc' })).toEqual(['Avatar', 'Episode 10', 'episode 2', 'Épisode spécial']);
  });

  it('sorts by duration and keeps unknown durations last in both directions', () => {
    expect(titles({ sort: 'duration' })).toEqual(['Episode 10', 'Épisode spécial', 'Avatar', 'episode 2']);
    expect(titles({ sort: 'duration', direction: 'desc' })).toEqual(['Avatar', 'Épisode spécial', 'Episode 10', 'episode 2']);
  });

  it('filters by title, ignoring case and accents', () => {
    expect(titles({ search: 'EPISODE' })).toEqual(['episode 2', 'Episode 10', 'Épisode spécial']);
    expect(titles({ search: 'spécial' })).toEqual(['Épisode spécial']);
    expect(titles({ search: 'special' })).toEqual(['Épisode spécial']);
    expect(titles({ search: 'nothing' })).toEqual([]);
  });

  it('does not modify the list it receives', () => {
    const before = items.map((i) => i.id);
    applyQuery(items, { search: '', sort: 'duration', direction: 'desc' });
    expect(items.map((i) => i.id)).toEqual(before);
  });
});
