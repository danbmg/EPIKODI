// Types du domaine partagés entre le process principal et la page.

export type MediaKind = 'video' | 'audio';

export interface Source {
  id: number;
  path: string;
  addedAt: number;
  lastScanAt: number | null;
  videoCount: number;
  audioCount: number;
  network: boolean; // dossier sur un partage réseau (SMB, NFS…)
  lastError: string | null; // erreur du dernier scan (dossier injoignable…)
}

export type MetadataStatus = 'pending' | 'done' | 'error';

export interface MediaItem {
  id: number;
  sourceId: number;
  path: string;
  kind: MediaKind;
  title: string;
  size: number;
  mtime: number;
  addedAt: number;
  // Rempli par ffprobe (null tant que inconnu).
  duration: number | null;
  artist: string | null;
  album: string | null;
  videoCodec: string | null;
  audioCodec: string | null;
  width: number | null;
  height: number | null;
  // Chemin de la miniature en cache (vidéos uniquement).
  thumbnail: string | null;
  metadataStatus: MetadataStatus;
  metadataError: string | null;
  // Position de reprise en secondes (0 = depuis le début).
  position: number;
  lastPlayedAt: number | null;
}

export interface Playlist {
  id: number;
  name: string;
  createdAt: number;
  itemCount: number;
  duration: number; // somme des durées connues, en secondes
}

// Un élément de playlist : `entryId` distingue deux fois le même média dans une playlist.
export interface PlaylistEntry {
  entryId: number;
  item: MediaItem;
}

export interface Podcast {
  id: number;
  feedUrl: string;
  title: string;
  author: string | null;
  description: string | null;
  imageUrl: string | null;
  link: string | null;
  addedAt: number;
  refreshedAt: number | null;
  episodeCount: number;
  unplayedCount: number;
}

export interface Episode {
  id: number;
  podcastId: number;
  title: string;
  description: string | null;
  publishedAt: number | null;
  duration: number | null;
  url: string; // fichier audio / vidéo lu en streaming
  kind: MediaKind;
  played: boolean;
  position: number;
}

// Flux ouvert par son URL (HTTP, HLS, radio…).
export interface Stream {
  id: number;
  url: string;
  title: string;
  kind: MediaKind;
  addedAt: number;
  lastPlayedAt: number | null;
}

// Infos d'un film trouvées sur TheMovieDB. `found` = false : aucune correspondance (mis en cache aussi).
export interface MovieInfo {
  mediaId: number;
  query: string; // titre cherché
  found: boolean;
  tmdbId: number | null;
  title: string | null;
  originalTitle: string | null;
  overview: string | null;
  tagline: string | null;
  year: number | null;
  rating: number | null; // note moyenne sur 10
  voteCount: number | null;
  runtime: number | null; // minutes
  genres: string[];
  posterUrl: string | null;
  backdropUrl: string | null;
  fetchedAt: number;
}

export interface Settings {
  tmdbApiKey: string;
  // Identifiants des plugins désactivés par l'utilisateur.
  disabledPlugins: string[];
  // Identifiant du thème choisi (nom du fichier .css sans extension).
  theme: string;
}

// Thème : variables CSS lues dans un fichier du dossier themes/.
export interface Theme {
  id: string;
  name: string;
  builtIn: boolean;
  colorScheme: 'light' | 'dark';
  variables: Record<string, string>;
  // Fichier inutilisable (le thème est alors affiché mais pas sélectionnable).
  error: string | null;
}

// Élément jouable fourni par un plugin (flux audio ou vidéo en http(s)).
export interface PluginItem {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  url: string;
  kind: MediaKind;
  artwork: string | null;
  live: boolean;
}

// Section de la sidebar ou source ajoutée par un plugin. `key` = "<plugin>/<id>".
export interface PluginView {
  key: string;
  pluginId: string;
  pluginName: string;
  title: string;
  icon: string;
}

export type PluginStatus = 'starting' | 'active' | 'disabled' | 'crashed' | 'invalid';

export interface PluginInfo {
  id: string;
  name: string;
  version: string;
  description: string;
  builtIn: boolean;
  status: PluginStatus;
  error: string | null;
  sections: PluginView[];
  sources: PluginView[];
}

export interface ScanSummary {
  added: number;
  updated: number;
  removed: number;
  total: number;
}

// Résultat d'une action utilisateur : soit une valeur, soit un message d'erreur lisible.
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
