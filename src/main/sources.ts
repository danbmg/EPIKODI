import fs from 'node:fs/promises';
import path from 'node:path';
import { UserError } from './errors';
import type { MediaLibrary } from './library';
import { scanFolder } from './scanner';
import type { ScanSummary, Source } from '../shared/media';

// Vérifie qu'un nouveau dossier ne recoupe pas une source existante (sinon doublons dans la bibliothèque).
export function findOverlap(folder: string, existing: string[]): string | null {
  for (const other of existing) {
    if (folder === other) return 'This folder is already in your library.';
    if (folder.startsWith(other + path.sep)) return `This folder is already included in the source ${other}.`;
    if (other.startsWith(folder + path.sep)) return `This folder contains the existing source ${other}. Remove it first.`;
  }
  return null;
}

async function assertDirectory(folder: string): Promise<void> {
  const stats = await fs.stat(folder).catch(() => null);
  if (!stats?.isDirectory()) throw new UserError(`Folder not found: ${folder}`);
}

// Gère le cycle de vie des sources : ajout, suppression et (re)scan.
export class SourceManager {
  private readonly scanning = new Set<number>();

  constructor(
    private readonly library: MediaLibrary,
    private readonly onChange: () => void = () => {},
  ) {}

  async add(folder: string): Promise<{ source: Source; summary: ScanSummary }> {
    const resolved = path.resolve(folder);
    await assertDirectory(resolved);
    const overlap = findOverlap(
      resolved,
      this.library.listSources().map((source) => source.path),
    );
    if (overlap) throw new UserError(overlap);

    const { id } = this.library.insertSource(resolved);
    try {
      const summary = await this.rescan(id);
      return { source: this.library.getSource(id) as Source, summary };
    } catch (error) {
      this.library.deleteSource(id);
      this.onChange();
      throw error;
    }
  }

  remove(id: number): void {
    if (!this.library.deleteSource(id)) throw new UserError('This source no longer exists.');
    this.onChange();
  }

  async rescan(id: number): Promise<ScanSummary> {
    const source = this.library.getSource(id);
    if (!source) throw new UserError('This source no longer exists.');
    if (this.scanning.has(id)) throw new UserError('This source is already being scanned.');

    this.scanning.add(id);
    try {
      // Dossier absent (disque débranché…) : on garde les médias connus plutôt que de tout effacer.
      await assertDirectory(source.path);
      const files = await scanFolder(source.path);
      // La source a pu être supprimée pendant le scan.
      if (!this.library.getSource(id)) throw new UserError('This source was removed during the scan.');
      const summary = this.library.syncSource(id, files);
      this.onChange();
      return summary;
    } finally {
      this.scanning.delete(id);
    }
  }
}
