import type {
  Episode,
  MediaItem,
  MediaKind,
  MovieInfo,
  Playlist,
  PlaylistEntry,
  PluginInfo,
  PluginItem,
  Podcast,
  Result,
  ScanSummary,
  Settings,
  Source,
  Stream,
  Theme,
} from './media';

// Contrat entre la page et le process principal : tout ce que la page peut demander passe par ici.
export interface EpikodiApi {
  getVersion(): Promise<string>;
  sources: {
    list(): Promise<Source[]>;
    // Ouvre le sélecteur de dossier puis scanne le dossier choisi. `null` si l'utilisateur annule.
    add(): Promise<Result<{ source: Source; summary: ScanSummary } | null>>;
    // Ajoute un dossier dont le chemin est saisi (partage réseau monté : /mnt/nas, \\serveur\partage…).
    addPath(path: string): Promise<Result<{ source: Source; summary: ScanSummary }>>;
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
  movies: {
    // Infos TheMovieDB déjà en cache (null si jamais cherchées), sans requête.
    cached(mediaId: number): Promise<MovieInfo | null>;
    // Infos depuis le cache ou cherchées sur TheMovieDB ; `query` force un autre titre.
    lookup(mediaId: number, query?: string): Promise<Result<MovieInfo>>;
  };
  plugins: {
    list(): Promise<PluginInfo[]>;
    // Éléments d'une section ou d'une source de plugin ("<plugin>/<id>").
    items(key: string): Promise<Result<PluginItem[]>>;
    setEnabled(id: string, enabled: boolean): Promise<Result<PluginInfo[]>>;
    openFolder(): Promise<void>;
    onChanged(listener: () => void): () => void;
  };
  themes: {
    // Relit les fichiers à chaque appel : un thème ajouté apparaît sans redémarrer.
    list(): Promise<Theme[]>;
    openFolder(): Promise<void>;
  };
  settings: {
    get(): Promise<Settings>;
    update(changes: Partial<Settings>): Promise<Result<Settings>>;
  };
  playlists: {
    list(): Promise<Playlist[]>;
    create(name: string): Promise<Result<Playlist>>;
    rename(id: number, name: string): Promise<Result<Playlist>>;
    remove(id: number): Promise<Result<void>>;
    entries(id: number): Promise<Result<PlaylistEntry[]>>;
    // Ajoute des médias à la fin ; renvoie le nombre ajouté.
    add(id: number, mediaIds: number[]): Promise<Result<number>>;
    removeEntry(id: number, entryId: number): Promise<void>;
    moveEntry(id: number, entryId: number, to: number): Promise<void>;
  };
  streams: {
    list(): Promise<Stream[]>;
    // Vérifie que le flux répond, puis le garde dans les flux récents.
    open(url: string): Promise<Result<Stream>>;
    remove(id: number): Promise<void>;
  };
  podcasts: {
    list(): Promise<Podcast[]>;
    // Télécharge le flux RSS et s'abonne au podcast.
    add(url: string): Promise<Result<Podcast>>;
    remove(id: number): Promise<Result<void>>;
    refresh(id: number): Promise<Result<{ podcast: Podcast; added: number }>>;
    episodes(podcastId: number): Promise<Episode[]>;
    episode(id: number): Promise<Episode | null>;
    setPlayed(episodeId: number, played: boolean): Promise<void>;
    savePosition(episodeId: number, seconds: number): Promise<void>;
  };
}
