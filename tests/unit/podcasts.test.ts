import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../../src/main/database';
import { cleanFeedUrl, PodcastService, type Fetcher } from '../../src/main/podcasts';
import { makeFeed, type TestEpisode } from '../fixtures/feeds';

const FEED_URL = 'https://example.com/feed.xml';
const ep = (n: number): TestEpisode => ({
  title: `Episode ${n}`,
  guid: `ep-${n}`,
  url: `https://cdn.example.com/${n}.mp3`,
  date: new Date(Date.UTC(2026, 0, n)).toUTCString(),
  duration: '60',
});

describe('PodcastService', () => {
  let db: Db;
  let feeds: Record<string, string | Error | number>;
  let podcasts: PodcastService;

  const fetcher: Fetcher = async (url) => {
    const answer = feeds[url];
    if (answer instanceof Error) throw answer;
    if (typeof answer === 'number') return new Response('nope', { status: answer });
    if (answer === undefined) return new Response('not found', { status: 404 });
    return new Response(answer);
  };

  beforeEach(() => {
    db = openDatabase(':memory:');
    podcasts = new PodcastService(db, fetcher);
    feeds = { [FEED_URL]: makeFeed('My Show', [ep(1), ep(2)]) };
  });

  afterEach(() => db.close());

  it('subscribes to a feed and lists its episodes, newest first', async () => {
    const podcast = await podcasts.add(` ${FEED_URL} `, 5);
    expect(podcast).toMatchObject({ title: 'My Show', author: 'Jane Doe', feedUrl: FEED_URL, episodeCount: 2, unplayedCount: 2, addedAt: 5 });
    expect(podcasts.episodes(podcast.id).map((e) => e.title)).toEqual(['Episode 2', 'Episode 1']);
    expect(podcasts.episodes(podcast.id)[0]).toMatchObject({ duration: 60, played: false, position: 0, kind: 'audio' });
  });

  it('refuses a second subscription to the same feed', async () => {
    await podcasts.add(FEED_URL);
    await expect(podcasts.add(FEED_URL)).rejects.toThrow('already subscribed');
  });

  it('explains why a feed could not be added', async () => {
    feeds['https://down.example.com/'] = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    feeds['https://html.example.com/'] = '<html><body>Hi</body></html>';
    feeds['https://error.example.com/'] = 500;
    await expect(podcasts.add('https://down.example.com/')).rejects.toThrow('Could not load the feed: the server could not be found.');
    await expect(podcasts.add('https://html.example.com/')).rejects.toThrow('does not point to a podcast RSS feed');
    await expect(podcasts.add('https://error.example.com/')).rejects.toThrow('the server answered 500');
    expect(podcasts.list()).toEqual([]);
  });

  it('marks episodes as played and keeps that on refresh', async () => {
    const { id } = await podcasts.add(FEED_URL);
    const [second, first] = podcasts.episodes(id);
    podcasts.savePosition(second.id, 30);
    podcasts.setPlayed(first.id, true);
    expect(podcasts.get(id)?.unplayedCount).toBe(1);

    feeds[FEED_URL] = makeFeed('My Show (renamed)', [ep(1), ep(2), ep(3)]);
    const { podcast, added } = await podcasts.refresh(id);
    expect(added).toBe(1);
    expect(podcast).toMatchObject({ title: 'My Show (renamed)', episodeCount: 3, unplayedCount: 2 });
    expect(podcasts.episode(first.id)).toMatchObject({ played: true, position: 0 });
    expect(podcasts.episode(second.id)).toMatchObject({ played: false, position: 30 });

    podcasts.setPlayed(second.id, true); // lu : la position repart à zéro
    expect(podcasts.episode(second.id)).toMatchObject({ played: true, position: 0 });
    podcasts.setPlayed(second.id, false);
    expect(podcasts.episode(second.id)?.played).toBe(false);
  });

  it('removes a podcast and its episodes', async () => {
    const { id } = await podcasts.add(FEED_URL);
    podcasts.remove(id);
    expect(podcasts.list()).toEqual([]);
    expect(podcasts.episodes(id)).toEqual([]);
    expect(() => podcasts.remove(id)).toThrow('no longer exists');
    await expect(podcasts.refresh(id)).rejects.toThrow('no longer exists');
  });

  it('only accepts http and https addresses', () => {
    expect(cleanFeedUrl('https://example.com/a feed.xml')).toBe('https://example.com/a%20feed.xml');
    expect(() => cleanFeedUrl('')).toThrow('Enter the address');
    expect(() => cleanFeedUrl('example.com/feed')).toThrow('not a valid address');
    expect(() => cleanFeedUrl('file:///etc/passwd')).toThrow('Only http');
  });
});
