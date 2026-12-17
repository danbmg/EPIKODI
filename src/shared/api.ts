import type { MediaItem, MediaKind, Result, ScanSummary, Source } from './media';

// Contrat entre la page et le process principal : tout ce que la page peut demander passe par ici.
export interface EpikodiApi {
  getVersion(): Promise<string>;
  sources: {
    list(): Promise<Source[]>;
    // Ouvre le sélecteur de dossier puis scanne le dossier choisi. `null` si l'utilisateur annule.
    add(): Promise<Result<{ source: Source; summary: ScanSummary } | null>>;
    remove(id: number): Promise<Result<void>>;
    rescan(id: number): Promise<Result<ScanSummary>>;
  };
  library: {
    list(kind: MediaKind): Promise<MediaItem[]>;
    get(id: number): Promise<MediaItem | null>;
    // Le fichier d'un média est-il toujours sur le disque ?
    exists(id: number): Promise<boolean>;
    savePosition(id: number, seconds: number): Promise<void>;
    // Appelé à chaque changement de la bibliothèque. Renvoie la fonction de désabonnement.
    onChanged(listener: () => void): () => void;
  };
}
