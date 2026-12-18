import fs from 'node:fs/promises';
import path from 'node:path';
import { UserError } from './errors';
import type { MediaLibrary } from './library';
import { scanFolder } from './scanner';
import type { ScanSummary, Source } from '../shared/media';

// Un dossier réseau injoignable (NFS figé, partage SMB perdu) peut bloquer l'accès disque très longtemps.
const ACCESS_TIMEOUT_MS = 5000;

// Types de système de fichiers réseau renvoyés par statfs (Linux).
const NETWORK_FS_TYPES = new Set([
  0xff534d42, // CIFS
  0xfe534d42, // SMB2
  0x517b, // SMB
  0x6969, // NFS
]);

// Vérifie qu'un nouveau dossier ne recoupe pas une source existante (sinon doublons dans la bibliothèque).
export function findOverlap(folder: string, existing: string[]): string | null {
  for (const other of existing) {
    if (folder === other) return 'This folder is already in your library.';
    if (folder.startsWith(other + path.sep)) return `This folder is already included in the source ${other}.`;
    if (other.startsWith(folder + path.sep)) return `This folder contains the existing source ${other}. Remove it first.`;
  }
  return null;
}

// Chemin de partage réseau reconnaissable à sa forme : \\serveur\partage, //serveur/partage ou montage GVFS.
export function looksLikeNetworkPath(folder: string): boolean {
  return /^(\\\\|\/\/)[^\\/]+[\\/][^\\/]+/.test(folder) || /\/gvfs\/(smb|nfs|afp|sftp|ftp|dav)/i.test(folder);
}

export async function isNetworkFolder(folder: string): Promise<boolean> {
  if (looksLikeNetworkPath(folder)) return true;
  try {
    return NETWORK_FS_TYPES.has((await fs.statfs(folder)).type);
  } catch {
    return false;
  }
}

// Chemin saisi à la main (partage réseau monté) : doit être absolu. Les adresses smb:// doivent être montées avant.
export function cleanTypedPath(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') throw new UserError('Enter the path of the folder.');
  const typed = value.trim();
  if (/^(smb|nfs|afp|ftp|sftp):\/\//i.test(typed)) {
    throw new UserError(
      'Network addresses must be mounted first (for example from your file manager). Then add the mounted folder, such as /mnt/nas/movies or \\\\server\\share.',
    );
  }
  if (!path.isAbsolute(typed) && !looksLikeNetworkPath(typed)) throw new UserError('Enter a full path, such as /mnt/nas/movies.');
  return typed;
}

export interface SourceOptions {
  // Le dossier existe-t-il ? (remplaçable dans les tests pour simuler un partage figé)
  isDirectory?: (folder: string) => Promise<boolean>;
  isNetwork?: (folder: string) => Promise<boolean>;
  accessTimeoutMs?: number;
}

const defaultIsDirectory = (folder: string) => fs.stat(folder).then((stats) => stats.isDirectory(), () => false);

// Gère le cycle de vie des sources : ajout, suppression et (re)scan.
export class SourceManager {
  private readonly scanning = new Set<number>();
  private readonly isDirectory: (folder: string) => Promise<boolean>;
  private readonly isNetwork: (folder: string) => Promise<boolean>;
  private readonly accessTimeoutMs: number;

  constructor(
    private readonly library: MediaLibrary,
    private readonly onChange: () => void = () => {},
    options: SourceOptions = {},
  ) {
    this.isDirectory = options.isDirectory ?? defaultIsDirectory;
    this.isNetwork = options.isNetwork ?? isNetworkFolder;
    this.accessTimeoutMs = options.accessTimeoutMs ?? ACCESS_TIMEOUT_MS;
  }

  async add(folder: string): Promise<{ source: Source; summary: ScanSummary }> {
    const resolved = looksLikeNetworkPath(folder) ? folder : path.resolve(folder);
    await this.assertDirectory(resolved);
    const overlap = findOverlap(
      resolved,
      this.library.listSources().map((source) => source.path),
    );
    if (overlap) throw new UserError(overlap);

    const network = await this.isNetwork(resolved);
    const { id } = this.library.insertSource(resolved, Date.now(), network);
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
      // Dossier absent (disque débranché, partage hors ligne…) : on garde les médias connus plutôt que de tout effacer.
      await this.assertDirectory(source.path, source.network);
      const files = await scanFolder(source.path);
      // La source a pu être supprimée pendant le scan.
      if (!this.library.getSource(id)) throw new UserError('This source was removed during the scan.');
      const summary = this.library.syncSource(id, files);
      this.library.setSourceError(id, null);
      this.onChange();
      return summary;
    } catch (error) {
      if (this.library.getSource(id)) {
        this.library.setSourceError(id, error instanceof Error ? error.message : String(error));
        this.onChange();
      }
      throw error;
    } finally {
      this.scanning.delete(id);
    }
  }

  // Le dossier existe et répond à temps. Sinon une erreur lisible, sans bloquer l'application.
  private async assertDirectory(folder: string, network = false): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), this.accessTimeoutMs);
    });
    const result = await Promise.race([this.isDirectory(folder), timeout]).finally(() => clearTimeout(timer));
    if (result === 'timeout') {
      throw new UserError(`The folder ${folder} cannot be reached: it did not answer in time. If it is on a network share, check your network connection.`);
    }
    if (!result) {
      const hint = network || looksLikeNetworkPath(folder) ? ' Check that the network share is mounted and reachable.' : '';
      throw new UserError(`Folder not found: ${folder}.${hint}`);
    }
  }
}
