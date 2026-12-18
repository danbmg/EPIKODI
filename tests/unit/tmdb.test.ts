import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../../src/main/database';
import { MediaLibrary } from '../../src/main/library';
import { MovieInfoService, parseMovieFileName } from '../../src/main/tmdb';
import type { Fetcher } from '../../src/main/podcasts';

describe('parseMovieFileName', () => {
  it('extracts the title and the year from release names', () => {
    expect(parseMovieFileName('The.Matrix.1999.1080p.BluRay.x264-GROUP')).toEqual({ query: 'The Matrix', year: 1999 });
    expect(parseMovieFileName('Blade Runner 2049 (2017)')).toEqual({ query: 'Blade Runner 2049', year: 2017 });
    expect(parseMovieFileName('Amélie [2001] MULTI 720p')).toEqual({ query: 'Amélie', year: 2001 });
    expect(parseMovieFileName('Inception_2010')).toEqual({ query: 'Inception', year: 2010 });
    expect(parseMovieFileName('Big Buck Bunny')).toEqual({ query: 'Big Buck Bunny', year: null });
    expect(parseMovieFileName('Sintel (trailer)')).toEqual({ query: 'Sintel', year: null });
    expect(parseMovieFileName('Dune.Part.Two.2160p.WEB-DL.DDP5.1')).toEqual({ query: 'Dune Part Two', year: null });
    expect(parseMovieFileName('2012')).toEqual({ query: '2012', year: null }); // un titre qui est une année
  });
});

describe('MovieInfoService', () => {
  let db: Db;
  let library: MediaLibrary;
  let key: string;
  let requests: { url: URL; headers: Record<string, string> }[];
  let responses: (url: URL) => Response;
  let service: MovieInfoService;
  let ids: Record<string, number>;

  const fetcher: Fetcher = async (url, init) => {
    const parsed = new URL(url);
    requests.push({ url: parsed, headers: init?.headers ?? {} });
    return responses(parsed);
  };

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const MATRIX = {
    id: 603,
    title: 'The Matrix',
    original_title: 'The Matrix',
    overview: 'A hacker learns the truth.',
    tagline: 'Welcome to the Real World.',
    release_date: '1999-03-31',
    vote_average: 8.2,
    vote_count: 25000,
    runtime: 136,
    genres: [{ name: 'Action' }, { name: 'Science Fiction' }],
    poster_path: '/matrix.jpg',
    backdrop_path: '/matrix-bg.jpg',
  };

  beforeEach(() => {
    db = openDatabase(':memory:');
    library = new MediaLibrary(db);
    const source = library.insertSource('/movies');
    library.syncSource(source.id, [
      { path: '/movies/The.Matrix.1999.1080p.mkv', kind: 'video', size: 1, mtime: 1 },
      { path: '/movies/Home video.mp4', kind: 'video', size: 1, mtime: 1 },
      { path: '/movies/song.mp3', kind: 'audio', size: 1, mtime: 1 },
    ]);
    ids = Object.fromEntries([...library.listMedia('video'), ...library.listMedia('audio')].map((m) => [m.title, m.id]));
    key = 'abc123';
    requests = [];
    responses = (url) => {
      if (url.pathname === '/3/search/movie') return json({ results: url.searchParams.get('query') === 'The Matrix' ? [{ id: 603 }] : [] });
      if (url.pathname === '/3/movie/603') return json(MATRIX);
      return json({}, 404);
    };
    service = new MovieInfoService(db, library, () => key, { apiUrl: 'https://tmdb.test', imageUrl: 'https://img.test/', fetcher });
  });

  afterEach(() => db.close());

  it('finds a movie from its file name and caches the result', async () => {
    const info = await service.lookup(ids['The.Matrix.1999.1080p'], undefined, 7);
    expect(info).toEqual({
      mediaId: ids['The.Matrix.1999.1080p'],
      query: 'The Matrix',
      found: true,
      tmdbId: 603,
      title: 'The Matrix',
      originalTitle: 'The Matrix',
      overview: 'A hacker learns the truth.',
      tagline: 'Welcome to the Real World.',
      year: 1999,
      rating: 8.2,
      voteCount: 25000,
      runtime: 136,
      genres: ['Action', 'Science Fiction'],
      posterUrl: 'https://img.test/w500/matrix.jpg',
      backdropUrl: 'https://img.test/w1280/matrix-bg.jpg',
      fetchedAt: 7,
    });
    expect(requests.map((r) => r.url.pathname)).toEqual(['/3/search/movie', '/3/movie/603']);
    expect(requests[0].url.searchParams.get('year')).toBe('1999');
    expect(requests[0].url.searchParams.get('api_key')).toBe('abc123');

    await service.lookup(ids['The.Matrix.1999.1080p']);
    expect(requests).toHaveLength(2); // depuis le cache
  });

  it('remembers that nothing was found, and searches again with another title', async () => {
    const info = await service.lookup(ids['Home video']);
    expect(info).toMatchObject({ found: false, query: 'Home video', title: null, genres: [] });
    await service.lookup(ids['Home video']);
    expect(requests).toHaveLength(1);

    const fixed = await service.lookup(ids['Home video'], 'The Matrix');
    expect(fixed).toMatchObject({ found: true, title: 'The Matrix', query: 'The Matrix' });
  });

  it('searches again without the year when nothing matches with it', async () => {
    responses = (url) => {
      if (url.pathname === '/3/search/movie') return json({ results: url.searchParams.has('year') ? [] : [{ id: 603 }] });
      return json(MATRIX);
    };
    expect((await service.lookup(ids['The.Matrix.1999.1080p'])).found).toBe(true);
    expect(requests.map((r) => r.url.searchParams.has('year'))).toEqual([true, false, false]);
  });

  it('sends a read access token in the Authorization header', async () => {
    key = 'eyJhbGciOiJIUzI1NiJ9.token';
    await service.lookup(ids['The.Matrix.1999.1080p']);
    expect(requests[0].headers.Authorization).toBe('Bearer eyJhbGciOiJIUzI1NiJ9.token');
    expect(requests[0].url.searchParams.has('api_key')).toBe(false);
  });

  it('explains what is wrong: no key, refused key, unreachable server, not a video', async () => {
    key = '';
    await expect(service.lookup(ids['The.Matrix.1999.1080p'])).rejects.toThrow('Add your TheMovieDB API key in Settings');
    key = 'bad';
    responses = () => json({ status_message: 'Invalid API key' }, 401);
    await expect(service.lookup(ids['The.Matrix.1999.1080p'])).rejects.toThrow('Your TheMovieDB API key was refused');
    responses = () => {
      throw new Error('net::ERR_INTERNET_DISCONNECTED');
    };
    await expect(service.lookup(ids['The.Matrix.1999.1080p'])).rejects.toThrow('TheMovieDB could not be reached: you are offline.');
    await expect(service.lookup(ids.song)).rejects.toThrow('no longer in the library');
    expect(service.cached(ids['The.Matrix.1999.1080p'])).toBeNull(); // rien de mis en cache après une erreur
  });
});
