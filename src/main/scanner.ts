import fs from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import path from 'node:path';
import { classifyFile } from './mediaTypes';
import type { MediaKind } from '../shared/media';

export interface ScannedFile {
  path: string;
  kind: MediaKind;
  size: number;
  mtime: number;
}

// Parcourt un dossier récursivement et renvoie les fichiers vidéo et audio trouvés.
// Les fichiers/dossiers cachés et les liens symboliques sont ignorés (pas de boucle possible).
// Un sous-dossier illisible est sauté ; seul un dossier racine illisible fait échouer le scan.
export async function scanFolder(root: string): Promise<ScannedFile[]> {
  const found: ScannedFile[] = [];
  const pending = [root];

  while (pending.length > 0) {
    const dir = pending.pop() as string;
    let entries: Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (dir === root) throw error;
      continue;
    }

    const files = await Promise.all(
      entries.map(async (entry): Promise<ScannedFile | null> => {
        if (entry.name.startsWith('.')) return null;
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          pending.push(fullPath);
          return null;
        }
        const kind = classifyFile(entry.name);
        if (!entry.isFile() || kind === 'other') return null;
        try {
          const stats = await fs.stat(fullPath);
          return { path: fullPath, kind, size: stats.size, mtime: Math.floor(stats.mtimeMs) };
        } catch {
          return null; // supprimé entre readdir et stat
        }
      }),
    );
    for (const file of files) if (file) found.push(file);
  }
  return found;
}
