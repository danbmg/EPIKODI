import path from 'node:path';
import type { Db } from './database';
import type { ScannedFile } from './scanner';
import type { MediaMetadata } from './metadata';
import type { MediaItem, MediaKind, ScanSummary, Source } from '../shared/media';

const SOURCE_COLUMNS = `
  s.id, s.path, s.added_at AS addedAt, s.last_scan_at AS lastScanAt, s.network, s.last_error AS lastError,
  COALESCE(SUM(m.kind = 'video'), 0) AS videoCount,
  COALESCE(SUM(m.kind = 'audio'), 0) AS audioCount`;

// Colonnes d'un média, préfixées par la table (utile dans les jointures).
export function mediaColumns(table = 'media'): string {
  return `
  ${table}.id, ${table}.source_id AS sourceId, ${table}.path, ${table}.kind, ${table}.title, ${table}.size,
  ${table}.mtime, ${table}.added_at AS addedAt, ${table}.duration, ${table}.artist, ${table}.album,
  ${table}.video_codec AS videoCodec, ${table}.audio_codec AS audioCodec, ${table}.width, ${table}.height,
  ${table}.thumbnail, ${table}.metadata_status AS metadataStatus, ${table}.metadata_error AS metadataError,
  ${table}.position, ${table}.last_played_at AS lastPlayedAt`;
}

const MEDIA_COLUMNS = mediaColumns();

type SourceRow = Omit<Source, 'network'> & { network: number };
const toSource = (row: SourceRow): Source => ({ ...row, network: row.network === 1 });

// Titre par défaut d'un média : le nom du fichier sans extension.
export function titleFromPath(filePath: string): string {
  return path.parse(filePath).name;
}

// Accès à la base : sources (dossiers suivis) et médias trouvés dedans.
export class MediaLibrary {
  constructor(private readonly db: Db) {}

  listSources(): Source[] {
    return (
      this.db
        .prepare(`SELECT ${SOURCE_COLUMNS} FROM sources s LEFT JOIN media m ON m.source_id = s.id GROUP BY s.id ORDER BY s.path`)
        .all() as SourceRow[]
    ).map(toSource);
  }

  getSource(id: number): Source | undefined {
    const row = this.db
      .prepare(`SELECT ${SOURCE_COLUMNS} FROM sources s LEFT JOIN media m ON m.source_id = s.id WHERE s.id = ? GROUP BY s.id`)
      .get(id) as SourceRow | undefined;
    return row ? toSource(row) : undefined;
  }

  insertSource(folder: string, now = Date.now(), network = false): Source {
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO sources (path, added_at, network) VALUES (?, ?, ?)')
      .run(folder, now, network ? 1 : 0);
    return this.getSource(Number(lastInsertRowid)) as Source;
  }

  // Erreur du dernier scan (null = le dernier scan a réussi).
  setSourceError(id: number, message: string | null): void {
    this.db.prepare('UPDATE sources SET last_error = ? WHERE id = ?').run(message, id);
  }

  // Supprime la source et ses médias (ON DELETE CASCADE). Renvoie false si elle n'existait pas.
  deleteSource(id: number): boolean {
    return this.db.prepare('DELETE FROM sources WHERE id = ?').run(id).changes > 0;
  }

  // Aligne les médias d'une source sur le résultat d'un scan : ajoute les nouveaux fichiers,
  // met à jour ceux qui ont changé et supprime ceux qui ont disparu. Tout en une transaction.
  syncSource(sourceId: number, files: ScannedFile[], now = Date.now()): ScanSummary {
    const existingRows = this.db
      .prepare('SELECT id, path, size, mtime FROM media WHERE source_id = ?')
      .all(sourceId) as { id: number; path: string; size: number; mtime: number }[];
    const insert = this.db.prepare(
      'INSERT INTO media (source_id, path, kind, title, size, mtime, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    // Un fichier modifié repasse en attente : ses métadonnées seront relues.
    const update = this.db.prepare(
      `UPDATE media SET kind = ?, size = ?, mtime = ?, title = ?, metadata_status = 'pending', metadata_error = NULL,
         position = 0
       WHERE id = ?`,
    );
    const remove = this.db.prepare('DELETE FROM media WHERE id = ?');

    return this.db.transaction((): ScanSummary => {
      const existing = new Map(existingRows.map((row) => [row.path, row]));
      let added = 0;
      let updated = 0;
      for (const file of files) {
        const row = existing.get(file.path);
        if (!row) {
          insert.run(sourceId, file.path, file.kind, titleFromPath(file.path), file.size, file.mtime, now);
          added++;
          continue;
        }
        existing.delete(file.path);
        if (row.size !== file.size || row.mtime !== file.mtime) {
          update.run(file.kind, file.size, file.mtime, titleFromPath(file.path), row.id);
          updated++;
        }
      }
      for (const stale of existing.values()) remove.run(stale.id);
      this.db.prepare('UPDATE sources SET last_scan_at = ? WHERE id = ?').run(now, sourceId);
      return { added, updated, removed: existing.size, total: files.length };
    })();
  }

  listMedia(kind: MediaKind): MediaItem[] {
    return this.db.prepare(`SELECT ${MEDIA_COLUMNS} FROM media WHERE kind = ? ORDER BY title`).all(kind) as MediaItem[];
  }

  getMedia(id: number): MediaItem | undefined {
    return this.db.prepare(`SELECT ${MEDIA_COLUMNS} FROM media WHERE id = ?`).get(id) as MediaItem | undefined;
  }

  // Médias dont les métadonnées restent à lire, sauf ceux déjà tentés (`skip`).
  pendingMetadata(limit: number, skip: Iterable<number> = []): MediaItem[] {
    const skipped = new Set(skip);
    return (
      this.db
        .prepare(`SELECT ${MEDIA_COLUMNS} FROM media WHERE metadata_status = 'pending' ORDER BY id LIMIT ?`)
        .all(limit + skipped.size) as MediaItem[]
    )
      .filter((item) => !skipped.has(item.id))
      .slice(0, limit);
  }

  // Enregistre les métadonnées lues. Le titre d'une piste audio vient de ses tags s'il y en a un.
  // Renvoie false si le média a été supprimé entre-temps.
  saveMetadata(id: number, metadata: MediaMetadata, thumbnail: string | null): boolean {
    return (
      this.db
        .prepare(
          `UPDATE media SET
             title = CASE WHEN kind = 'audio' AND @title IS NOT NULL THEN @title ELSE title END,
             duration = @duration, artist = @artist, album = @album,
             video_codec = @videoCodec, audio_codec = @audioCodec, width = @width, height = @height,
             thumbnail = @thumbnail, metadata_status = 'done', metadata_error = NULL
           WHERE id = @id`,
        )
        .run({ ...metadata, thumbnail, id }).changes > 0
    );
  }

  markMetadataError(id: number, message: string): void {
    this.db.prepare(`UPDATE media SET metadata_status = 'error', metadata_error = ? WHERE id = ?`).run(message, id);
  }

  savePosition(id: number, position: number, now = Date.now()): void {
    this.db.prepare('UPDATE media SET position = ?, last_played_at = ? WHERE id = ?').run(position, now, id);
  }

  thumbnailPaths(): Set<string> {
    const rows = this.db.prepare('SELECT thumbnail FROM media WHERE thumbnail IS NOT NULL').all() as {
      thumbnail: string;
    }[];
    return new Set(rows.map((row) => row.thumbnail));
  }
}
