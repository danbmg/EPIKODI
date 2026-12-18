import type { Db } from './database';
import { UserError } from './errors';
import { parseFeed, type Feed } from './rss';
import type { Episode, Podcast } from '../shared/media';

export type Fetcher = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;

const FETCH_TIMEOUT_MS = 15_000;

const PODCAST_COLUMNS = `
  p.id, p.feed_url AS feedUrl, p.title, p.author, p.description, p.image_url AS imageUrl, p.link,
  p.added_at AS addedAt, p.refreshed_at AS refreshedAt,
  COUNT(e.id) AS episodeCount, COALESCE(SUM(e.played = 0), 0) AS unplayedCount`;

const EPISODE_COLUMNS = `
  id, podcast_id AS podcastId, title, description, published_at AS publishedAt, duration, url, kind,
  played, position`;

type EpisodeRow = Omit<Episode, 'played'> & { played: number };
const toEpisode = (row: EpisodeRow): Episode => ({ ...row, played: row.played === 1 });

// Adresse de flux valide (http / https), ou erreur lisible.
export function cleanFeedUrl(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') throw new UserError('Enter the address of the RSS feed.');
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new UserError('This is not a valid address. It should look like https://example.com/feed.xml');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new UserError('Only http:// and https:// feeds are supported.');
  return url.href;
}

// Podcasts : abonnement par flux RSS, liste des épisodes, épisodes lus.
export class PodcastService {
  constructor(
    private readonly db: Db,
    private readonly fetcher: Fetcher = (url, init) => fetch(url, init),
  ) {}

  list(): Podcast[] {
    return this.db
      .prepare(`SELECT ${PODCAST_COLUMNS} FROM podcasts p LEFT JOIN episodes e ON e.podcast_id = p.id GROUP BY p.id ORDER BY p.title COLLATE NOCASE`)
      .all() as Podcast[];
  }

  get(id: number): Podcast | undefined {
    return this.db
      .prepare(`SELECT ${PODCAST_COLUMNS} FROM podcasts p LEFT JOIN episodes e ON e.podcast_id = p.id WHERE p.id = ? GROUP BY p.id`)
      .get(id) as Podcast | undefined;
  }

  // Télécharge le flux, puis enregistre le podcast et ses épisodes.
  async add(url: unknown, now = Date.now()): Promise<Podcast> {
    const feedUrl = cleanFeedUrl(url);
    if (this.db.prepare('SELECT 1 FROM podcasts WHERE feed_url = ?').get(feedUrl)) {
      throw new UserError('You are already subscribed to this podcast.');
    }
    const feed = await this.download(feedUrl);
    const id = this.db.transaction(() => {
      const { lastInsertRowid } = this.db
        .prepare(
          `INSERT INTO podcasts (feed_url, title, author, description, image_url, link, added_at, refreshed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(feedUrl, feed.title, feed.author, feed.description, feed.imageUrl, feed.link, now, now);
      this.saveEpisodes(Number(lastInsertRowid), feed);
      return Number(lastInsertRowid);
    })();
    return this.get(id) as Podcast;
  }

  // Relit le flux : nouveaux épisodes ajoutés, existants mis à jour (lu / position conservés).
  async refresh(id: number, now = Date.now()): Promise<{ podcast: Podcast; added: number }> {
    const podcast = this.get(id);
    if (!podcast) throw new UserError('This podcast no longer exists.');
    const feed = await this.download(podcast.feedUrl);
    const added = this.db.transaction(() => {
      this.db
        .prepare('UPDATE podcasts SET title = ?, author = ?, description = ?, image_url = ?, link = ?, refreshed_at = ? WHERE id = ?')
        .run(feed.title, feed.author, feed.description, feed.imageUrl, feed.link, now, id);
      return this.saveEpisodes(id, feed);
    })();
    return { podcast: this.get(id) as Podcast, added };
  }

  remove(id: number): void {
    if (this.db.prepare('DELETE FROM podcasts WHERE id = ?').run(id).changes === 0) throw new UserError('This podcast no longer exists.');
  }

  // Épisodes du plus récent au plus ancien.
  episodes(podcastId: number): Episode[] {
    return (
      this.db
        .prepare(`SELECT ${EPISODE_COLUMNS} FROM episodes WHERE podcast_id = ? ORDER BY published_at IS NULL, published_at DESC, id`)
        .all(podcastId) as EpisodeRow[]
    ).map(toEpisode);
  }

  episode(id: number): Episode | undefined {
    const row = this.db.prepare(`SELECT ${EPISODE_COLUMNS} FROM episodes WHERE id = ?`).get(id) as EpisodeRow | undefined;
    return row ? toEpisode(row) : undefined;
  }

  // Marquer lu remet la position à zéro : un épisode relu repart du début.
  setPlayed(id: number, played: boolean): void {
    this.db.prepare('UPDATE episodes SET played = ?, position = CASE WHEN ? THEN 0 ELSE position END WHERE id = ?').run(played ? 1 : 0, played ? 1 : 0, id);
  }

  savePosition(id: number, position: number): void {
    this.db.prepare('UPDATE episodes SET position = ? WHERE id = ?').run(position, id);
  }

  private saveEpisodes(podcastId: number, feed: Feed): number {
    const insert = this.db.prepare(
      `INSERT INTO episodes (podcast_id, guid, title, description, published_at, duration, url, kind)
       VALUES (@podcastId, @guid, @title, @description, @publishedAt, @duration, @url, @kind)
       ON CONFLICT (podcast_id, guid) DO UPDATE SET
         title = excluded.title, description = excluded.description, published_at = excluded.published_at,
         duration = COALESCE(excluded.duration, duration), url = excluded.url, kind = excluded.kind`,
    );
    const before = (this.db.prepare('SELECT COUNT(*) AS n FROM episodes WHERE podcast_id = ?').get(podcastId) as { n: number }).n;
    for (const episode of feed.episodes) insert.run({ podcastId, ...episode });
    const after = (this.db.prepare('SELECT COUNT(*) AS n FROM episodes WHERE podcast_id = ?').get(podcastId) as { n: number }).n;
    return after - before;
  }

  private async download(url: string): Promise<Feed> {
    let body: string;
    try {
      const response = await this.fetcher(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!response.ok) throw new Error(`the server answered ${response.status}`);
      body = await response.text();
    } catch (error) {
      const reason = error instanceof Error && error.name === 'TimeoutError' ? 'the server did not answer in time' : describe(error);
      throw new UserError(`Could not load the feed: ${reason}.`);
    }
    try {
      return parseFeed(body);
    } catch {
      throw new UserError('This address does not point to a podcast RSS feed.');
    }
  }
}

function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  // fetch d'undici cache la vraie raison (DNS, connexion refusée…) dans `cause`.
  const cause = (error as Error & { cause?: { code?: string; message?: string } }).cause;
  if (cause?.code === 'ENOTFOUND') return 'the server could not be found';
  if (cause?.code === 'ECONNREFUSED') return 'the connection was refused';
  return cause?.message ?? error.message;
}
