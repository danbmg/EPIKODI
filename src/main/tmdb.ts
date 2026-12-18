import type { Db } from './database';
import { UserError } from './errors';
import type { MediaLibrary } from './library';
import type { Fetcher } from './podcasts';
import { describeNetworkError } from './streams';
import type { MovieInfo } from '../shared/media';

const API_URL = 'https://api.themoviedb.org';
const IMAGE_URL = 'https://image.tmdb.org/t/p/';
const TIMEOUT_MS = 10_000;

// Mots qui suivent le titre dans les noms de fichiers ("The.Matrix.1999.1080p.BluRay.x264") : on coupe là.
const JUNK = new RegExp(
  '\\b(' +
    [
      '\\d{3,4}p', '4k', 'uhd', 'hdr\\d*', 'bluray', 'blu-ray', 'brrip', 'bdrip', 'webrip', 'web-?dl', 'web', 'hdtv', 'dvdrip', 'dvdscr',
      'hdrip', 'remux', 'x26[45]', 'h\\.?26[45]', 'hevc', 'avc', 'xvid', 'divx', 'aac\\d*', 'ac3', 'dts', 'atmos', 'ddp?\\d', 'proper',
      'repack', 'extended', 'unrated', 'remastered', 'multi', 'vostfr', 'vf', 'truefrench', 'french', 'subbed', 'dubbed',
    ].join('|') +
    ')\\b',
  'i',
);

// Titre et année à chercher, tirés du nom de fichier.
export function parseMovieFileName(name: string): { query: string; year: number | null } {
  let text = name.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
  let year: number | null = null;
  // La dernière année du nom (pas en tête) : "Blade Runner 2049 (2017)" → 2017.
  const years = [...text.matchAll(/(?<=^|[\s([])((?:19|20)\d{2})(?=[\s)\]]|$)/g)].filter((match) => (match.index ?? 0) > 0);
  const yearMatch = years.at(-1);
  if (yearMatch?.index !== undefined) {
    year = Number(yearMatch[1]);
    text = text.slice(0, yearMatch.index).replace(/[\s([]+$/, '');
  }
  const junk = text.match(JUNK);
  if (junk?.index) text = text.slice(0, junk.index);
  const query = text
    .replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g, ' ') // "(trailer)", "[groupe]"…
    .replace(/[-–]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { query: query || name.trim(), year };
}

interface TmdbMovie {
  id: number;
  title?: string;
  original_title?: string;
  overview?: string;
  tagline?: string;
  release_date?: string;
  vote_average?: number;
  vote_count?: number;
  runtime?: number;
  genres?: { name: string }[];
  poster_path?: string | null;
  backdrop_path?: string | null;
}

interface MovieRow {
  mediaId: number;
  query: string;
  tmdbId: number | null;
  title: string | null;
  originalTitle: string | null;
  overview: string | null;
  tagline: string | null;
  releaseDate: string | null;
  rating: number | null;
  voteCount: number | null;
  runtime: number | null;
  genres: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  fetchedAt: number;
}

export interface TmdbOptions {
  apiUrl?: string;
  imageUrl?: string;
  fetcher?: Fetcher;
}

// Infos de films sur TheMovieDB, recherchées d'après le nom du fichier et gardées en cache dans la base.
export class MovieInfoService {
  private readonly apiUrl: string;
  private readonly imageUrl: string;
  private readonly fetcher: Fetcher;

  constructor(
    private readonly db: Db,
    private readonly library: MediaLibrary,
    private readonly apiKey: () => string,
    options: TmdbOptions = {},
  ) {
    this.apiUrl = (options.apiUrl ?? API_URL).replace(/\/$/, '');
    this.imageUrl = options.imageUrl ?? IMAGE_URL;
    this.fetcher = options.fetcher ?? ((url, init) => fetch(url, init));
  }

  // Infos en cache, sans requête. null si le film n'a jamais été cherché.
  cached(mediaId: number): MovieInfo | null {
    const row = this.db
      .prepare(
        `SELECT media_id AS mediaId, query, tmdb_id AS tmdbId, title, original_title AS originalTitle, overview, tagline,
           release_date AS releaseDate, rating, vote_count AS voteCount, runtime, genres, poster_path AS posterPath,
           backdrop_path AS backdropPath, fetched_at AS fetchedAt
         FROM movie_info WHERE media_id = ?`,
      )
      .get(mediaId) as MovieRow | undefined;
    return row ? this.toInfo(row) : null;
  }

  // Infos du film : depuis le cache, sinon cherchées sur TheMovieDB (avec `query` pour forcer un autre titre).
  async lookup(mediaId: number, query?: string, now = Date.now()): Promise<MovieInfo> {
    const item = this.library.getMedia(mediaId);
    if (!item || item.kind !== 'video') throw new UserError('This video is no longer in the library.');
    const cached = this.cached(mediaId);
    if (cached && query === undefined) return cached;

    const key = this.apiKey();
    if (!key) throw new UserError('Add your TheMovieDB API key in Settings to show posters and synopses.');
    const parsed = query?.trim() ? { query: query.trim(), year: null } : parseMovieFileName(item.title);
    const match = (await this.search(key, parsed.query, parsed.year)) ?? (parsed.year ? await this.search(key, parsed.query, null) : null);
    const movie = match ? await this.request<TmdbMovie>(key, `/3/movie/${match.id}`, {}) : null;
    this.save(mediaId, parsed.query, movie, now);
    return this.cached(mediaId) as MovieInfo;
  }

  private async search(key: string, query: string, year: number | null): Promise<{ id: number } | null> {
    const params: Record<string, string> = { query, include_adult: 'false' };
    if (year) params.year = String(year);
    const { results } = await this.request<{ results?: { id: number }[] }>(key, '/3/search/movie', params);
    return results?.[0] ?? null;
  }

  private async request<T>(key: string, path: string, params: Record<string, string>): Promise<T> {
    const url = new URL(this.apiUrl + path);
    for (const [name, value] of Object.entries({ ...params, language: 'en-US' })) url.searchParams.set(name, value);
    const headers: Record<string, string> = { Accept: 'application/json' };
    // Jeton "API Read Access Token" (v4, un JWT) ou clé API v3 classique : les deux sont acceptés.
    if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
    else url.searchParams.set('api_key', key);

    let response: Response;
    try {
      response = await this.fetcher(url.href, { signal: AbortSignal.timeout(TIMEOUT_MS), headers });
    } catch (error) {
      const reason = error instanceof Error && error.name === 'TimeoutError' ? 'it did not answer in time' : describeNetworkError(error);
      throw new UserError(`TheMovieDB could not be reached: ${reason}.`);
    }
    if (response.status === 401) throw new UserError('Your TheMovieDB API key was refused. Check it in Settings.');
    if (!response.ok) throw new UserError(`TheMovieDB answered with an error (${response.status}). Try again later.`);
    return (await response.json()) as T;
  }

  private save(mediaId: number, query: string, movie: TmdbMovie | null, now: number): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO movie_info (media_id, query, tmdb_id, title, original_title, overview, tagline, release_date,
           rating, vote_count, runtime, genres, poster_path, backdrop_path, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        mediaId,
        query,
        movie?.id ?? null,
        movie?.title ?? null,
        movie?.original_title ?? null,
        movie?.overview || null,
        movie?.tagline || null,
        movie?.release_date || null,
        movie?.vote_count ? (movie.vote_average ?? null) : null,
        movie?.vote_count ?? null,
        movie?.runtime || null,
        movie ? JSON.stringify((movie.genres ?? []).map((genre) => genre.name)) : null,
        movie?.poster_path ?? null,
        movie?.backdrop_path ?? null,
        now,
      );
  }

  private toInfo(row: MovieRow): MovieInfo {
    const year = row.releaseDate ? Number(row.releaseDate.slice(0, 4)) : NaN;
    return {
      mediaId: row.mediaId,
      query: row.query,
      found: row.tmdbId !== null,
      tmdbId: row.tmdbId,
      title: row.title,
      originalTitle: row.originalTitle,
      overview: row.overview,
      tagline: row.tagline,
      year: Number.isFinite(year) ? year : null,
      rating: row.rating,
      voteCount: row.voteCount,
      runtime: row.runtime,
      genres: row.genres ? (JSON.parse(row.genres) as string[]) : [],
      posterUrl: row.posterPath ? `${this.imageUrl}w500${row.posterPath}` : null,
      backdropUrl: row.backdropPath ? `${this.imageUrl}w1280${row.backdropPath}` : null,
      fetchedAt: row.fetchedAt,
    };
  }
}
