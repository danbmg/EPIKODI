import path from 'node:path';
import type { Db } from './database';
import type { ScannedFile } from './scanner';
import type { MediaItem, MediaKind, ScanSummary, Source } from '../shared/media';

const SOURCE_COLUMNS = `
  s.id, s.path, s.added_at AS addedAt, s.last_scan_at AS lastScanAt,
  COALESCE(SUM(m.kind = 'video'), 0) AS videoCount,
  COALESCE(SUM(m.kind = 'audio'), 0) AS audioCount`;

const MEDIA_COLUMNS = `
  id, source_id AS sourceId, path, kind, title, size, mtime, added_at AS addedAt`;

// Titre par défaut d'un média : le nom du fichier sans extension.
export function titleFromPath(filePath: string): string {
  return path.parse(filePath).name;
}

// Accès à la base : sources (dossiers suivis) et médias trouvés dedans.
export class MediaLibrary {
  constructor(private readonly db: Db) {}

  listSources(): Source[] {
    return this.db
      .prepare(`SELECT ${SOURCE_COLUMNS} FROM sources s LEFT JOIN media m ON m.source_id = s.id GROUP BY s.id ORDER BY s.path`)
      .all() as Source[];
  }

  getSource(id: number): Source | undefined {
    return this.db
      .prepare(`SELECT ${SOURCE_COLUMNS} FROM sources s LEFT JOIN media m ON m.source_id = s.id WHERE s.id = ? GROUP BY s.id`)
      .get(id) as Source | undefined;
  }

  insertSource(folder: string, now = Date.now()): Source {
    const { lastInsertRowid } = this.db.prepare('INSERT INTO sources (path, added_at) VALUES (?, ?)').run(folder, now);
    return this.getSource(Number(lastInsertRowid)) as Source;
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
    const update = this.db.prepare('UPDATE media SET kind = ?, size = ?, mtime = ? WHERE id = ?');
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
          update.run(file.kind, file.size, file.mtime, row.id);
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
}
