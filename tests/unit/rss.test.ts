import { describe, expect, it } from 'vitest';
import { parseDuration, parseFeed, stripHtml } from '../../src/main/rss';
import { makeFeed } from '../fixtures/feeds';

describe('parseFeed', () => {
  it('reads the podcast and its episodes', () => {
    const feed = parseFeed(
      makeFeed('My Show', [
        { title: 'Episode 2', guid: 'ep-2', url: 'https://cdn.example.com/2.mp3', date: 'Tue, 06 Jan 2026 10:00:00 GMT', duration: '1:02:03' },
        { title: 'Episode 1', url: 'https://cdn.example.com/1.mp4', date: 'Mon, 05 Jan 2026 10:00:00 GMT', duration: '95', type: 'video/mp4' },
      ]),
    );
    expect(feed).toMatchObject({
      title: 'My Show',
      author: 'Jane Doe',
      description: 'A podcast & its episodes',
      imageUrl: 'https://example.com/cover.jpg',
      link: 'https://example.com/',
    });
    expect(feed.episodes).toEqual([
      {
        guid: 'ep-2',
        title: 'Episode 2',
        description: 'About Episode 2',
        publishedAt: Date.UTC(2026, 0, 6, 10),
        duration: 3723,
        url: 'https://cdn.example.com/2.mp3',
        kind: 'audio',
      },
      expect.objectContaining({ guid: 'https://cdn.example.com/1.mp4', duration: 95, kind: 'video' }), // guid absent : l'URL
    ]);
  });

  it('skips items without a playable enclosure and keeps text titles as text', () => {
    const feed = parseFeed(
      makeFeed('2024', [{ title: '1984', url: 'ftp://example.com/x.mp3', date: 'nope' }], '<item><title>No file</title></item>'),
    );
    expect(feed.title).toBe('2024');
    expect(feed.episodes).toEqual([]);
  });

  it('rejects documents that are not RSS feeds', () => {
    expect(() => parseFeed('<html><body>Hello</body></html>')).toThrow('no RSS channel');
    expect(() => parseFeed('not xml <<<')).toThrow();
    expect(() => parseFeed('')).toThrow();
  });
});

describe('feed helpers', () => {
  it('parses iTunes durations', () => {
    expect(parseDuration('1:02:03')).toBe(3723);
    expect(parseDuration('02:03')).toBe(123);
    expect(parseDuration('360')).toBe(360);
    expect(parseDuration('abc')).toBeNull();
    expect(parseDuration('0')).toBeNull();
    expect(parseDuration(null)).toBeNull();
  });

  it('keeps only the text of HTML descriptions', () => {
    expect(stripHtml('<p>Hello <a href="x">world</a></p><p>Second&nbsp;line &amp; more</p>')).toBe('Hello world\nSecond line & more');
    expect(stripHtml('<br/>')).toBeNull();
  });
});
