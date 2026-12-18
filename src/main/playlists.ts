import type { Db } from './database';
import { UserError } from './errors';
import { mediaColumns } from './library';
import type { MediaItem, Playlist, PlaylistEntry } from '../shared/media';

const MAX_NAME_LENGTH = 100;

const PLAYLIST_COLUMNS = `
  p.id, p.name, p.created_at AS createdAt,
  COUNT(m.id) AS itemCount, COALESCE(SUM(m.duration), 0) AS duration`;

// Nom de playlist nettoyé, ou erreur lisible.
export function cleanPlaylistName(name: unknown): string {
  if (typeof name !== 'string') throw new UserError('The playlist name is missing.');
  const trimmed = name.replace(/\s+/g, ' ').trim();
  if (trimmed === '') throw new UserError('The playlist name cannot be empty.');
  if (trimmed.length > MAX_NAME_LENGTH) throw new UserError(`The playlist name is too long (${MAX_NAME_LENGTH} characters max).`);
  return trimmed;
}

// Playlists enregistrées en base : listes ordonnées de médias de la bibliothèque.
export class PlaylistStore {
  constructor(private readonly db: Db) {}

  list(): Playlist[] {
    return this.db
      .prepare(
        `SELECT ${PLAYLIST_COLUMNS} FROM playlists p
         LEFT JOIN playlist_items pi ON pi.playlist_id = p.id LEFT JOIN media m ON m.id = pi.media_id
         GROUP BY p.id ORDER BY p.name COLLATE NOCASE`,
      )
      .all() as Playlist[];
  }

  get(id: number): Playlist | undefined {
    return this.db
      .prepare(
        `SELECT ${PLAYLIST_COLUMNS} FROM playlists p
         LEFT JOIN playlist_items pi ON pi.playlist_id = p.id LEFT JOIN media m ON m.id = pi.media_id
         WHERE p.id = ? GROUP BY p.id`,
      )
      .get(id) as Playlist | undefined;
  }

  create(name: unknown, now = Date.now()): Playlist {
    const clean = cleanPlaylistName(name);
    this.assertFreeName(clean);
    const { lastInsertRowid } = this.db.prepare('INSERT INTO playlists (name, created_at) VALUES (?, ?)').run(clean, now);
    return this.get(Number(lastInsertRowid)) as Playlist;
  }

  rename(id: number, name: unknown): Playlist {
    const clean = cleanPlaylistName(name);
    this.assertExists(id);
    this.assertFreeName(clean, id);
    this.db.prepare('UPDATE playlists SET name = ? WHERE id = ?').run(clean, id);
    return this.get(id) as Playlist;
  }

  delete(id: number): void {
    if (this.db.prepare('DELETE FROM playlists WHERE id = ?').run(id).changes === 0) {
      throw new UserError('This playlist no longer exists.');
    }
  }

  entries(id: number): PlaylistEntry[] {
    this.assertExists(id);
    const rows = this.db
      .prepare(
        `SELECT pi.id AS entryId, ${mediaColumns('m')} FROM playlist_items pi JOIN media m ON m.id = pi.media_id
         WHERE pi.playlist_id = ? ORDER BY pi.position, pi.id`,
      )
      .all(id) as (MediaItem & { entryId: number })[];
    return rows.map(({ entryId, ...item }) => ({ entryId, item }));
  }

  // Ajoute des médias à la fin de la playlist. Les ids inconnus sont ignorés. Renvoie le nombre ajouté.
  add(id: number, mediaIds: number[]): number {
    this.assertExists(id);
    const exists = this.db.prepare('SELECT 1 FROM media WHERE id = ?');
    const insert = this.db.prepare('INSERT INTO playlist_items (playlist_id, media_id, position) VALUES (?, ?, ?)');
    return this.db.transaction(() => {
      const { last } = this.db
        .prepare('SELECT COALESCE(MAX(position), -1) AS last FROM playlist_items WHERE playlist_id = ?')
        .get(id) as { last: number };
      let position = last;
      let added = 0;
      for (const mediaId of mediaIds) {
        if (!exists.get(mediaId)) continue;
        insert.run(id, mediaId, ++position);
        added++;
      }
      return added;
    })();
  }

  removeEntry(id: number, entryId: number): void {
    this.db.prepare('DELETE FROM playlist_items WHERE playlist_id = ? AND id = ?').run(id, entryId);
  }

  // Déplace une entrée à l'index `to` (0 = en tête).
  moveEntry(id: number, entryId: number, to: number): void {
    const ids = this.entries(id).map((entry) => entry.entryId);
    const from = ids.indexOf(entryId);
    if (from < 0) return;
    ids.splice(from, 1);
    ids.splice(Math.max(0, Math.min(to, ids.length)), 0, entryId);
    const update = this.db.prepare('UPDATE playlist_items SET position = ? WHERE id = ?');
    this.db.transaction(() => ids.forEach((entry, position) => update.run(position, entry)))();
  }

  private assertExists(id: number): void {
    if (!this.db.prepare('SELECT 1 FROM playlists WHERE id = ?').get(id)) throw new UserError('This playlist no longer exists.');
  }

  private assertFreeName(name: string, except?: number): void {
    const row = this.db.prepare('SELECT id FROM playlists WHERE name = ? COLLATE NOCASE').get(name) as { id: number } | undefined;
    if (row && row.id !== except) throw new UserError(`A playlist named “${name}” already exists.`);
  }
}
