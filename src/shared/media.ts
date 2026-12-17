// Types du domaine partagés entre le process principal et la page.

export type MediaKind = 'video' | 'audio';

export interface Source {
  id: number;
  path: string;
  addedAt: number;
  lastScanAt: number | null;
  videoCount: number;
  audioCount: number;
}

export interface MediaItem {
  id: number;
  sourceId: number;
  path: string;
  kind: MediaKind;
  title: string;
  size: number;
  mtime: number;
  addedAt: number;
}

export interface ScanSummary {
  added: number;
  updated: number;
  removed: number;
  total: number;
}

// Résultat d'une action utilisateur : soit une valeur, soit un message d'erreur lisible.
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
