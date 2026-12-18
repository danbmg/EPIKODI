import type { Episode, MediaItem, MediaKind, PluginItem, PluginView, Stream } from '../../shared/media';

// Tout ce que le lecteur sait jouer (média de la bibliothèque, épisode de podcast…), sous une forme commune.
export interface Playable {
  key: string; // unique par contenu : "media:12", "episode:3"…
  kind: MediaKind;
  title: string;
  subtitle: string;
  src: string;
  artwork: string | null;
  duration: number | null;
  // Média de la bibliothèque : infos de codec pour les messages d'erreur.
  media: MediaItem | null;
  // Épisode de podcast (lu en streaming).
  episode: Episode | null;
  // Position enregistrée (secondes) et faut-il proposer de la reprendre.
  position: number;
  resumable: boolean;
}

export function fromMedia(item: MediaItem): Playable {
  return {
    key: `media:${item.id}`,
    kind: item.kind,
    title: item.title,
    subtitle: item.kind === 'audio' ? [item.artist, item.album].filter(Boolean).join(' · ') : 'Video',
    // `v` force le rechargement si le fichier a changé depuis la dernière lecture.
    src: `epikodi://media/${item.id}?v=${item.mtime}`,
    artwork: item.thumbnail ? `epikodi://thumb/${item.id}?v=${item.mtime}` : null,
    duration: item.duration,
    media: item,
    episode: null,
    position: item.position,
    resumable: item.kind === 'video',
  };
}

export interface PodcastInfo {
  title: string;
  imageUrl: string | null;
}

export function fromEpisode(episode: Episode, podcast: PodcastInfo): Playable {
  return {
    key: `episode:${episode.id}`,
    kind: episode.kind,
    title: episode.title,
    subtitle: podcast.title,
    src: episode.url,
    artwork: podcast.imageUrl,
    duration: episode.duration,
    media: null,
    episode,
    position: episode.position,
    resumable: true, // les épisodes sont longs : on propose toujours de reprendre
  };
}

// Flux ouvert par son URL : en direct ou non, on ne garde pas de position.
export function fromStream(stream: Stream): Playable {
  return {
    key: `stream:${stream.id}`,
    kind: stream.kind,
    title: stream.title,
    subtitle: new URL(stream.url).host,
    src: stream.url,
    artwork: null,
    duration: null,
    media: null,
    episode: null,
    position: 0,
    resumable: false,
  };
}

// Élément d'une section ou d'une source de plugin (flux distant, sans position enregistrée).
export function fromPluginItem(item: PluginItem, view: PluginView): Playable {
  return {
    key: `plugin:${view.key}:${item.id}`,
    kind: item.kind,
    title: item.title,
    subtitle: item.subtitle || view.title,
    src: item.url,
    artwork: item.artwork,
    duration: null,
    media: null,
    episode: null,
    position: 0,
    resumable: false,
  };
}

// Version à jour d'un élément (la position enregistrée a pu changer depuis l'affichage de la liste).
export async function refreshPlayable(playable: Playable): Promise<Playable> {
  if (playable.episode) {
    const episode = await window.epikodi.podcasts.episode(playable.episode.id);
    return episode ? fromEpisode(episode, { title: playable.subtitle, imageUrl: playable.artwork }) : playable;
  }
  if (!playable.media) return playable;
  const item = await window.epikodi.library.get(playable.media.id);
  return item ? fromMedia(item) : playable;
}

// Enregistre la position de lecture (seuls les contenus "reprenables" la gardent).
export function savePlayablePosition(playable: Playable, seconds: number): void {
  if (!playable.resumable) return;
  if (playable.episode) void window.epikodi.podcasts.savePosition(playable.episode.id, seconds);
  else if (playable.media) void window.epikodi.library.savePosition(playable.media.id, seconds);
}

// Lecture allée jusqu'au bout : un épisode est marqué comme lu.
export async function finishPlayable(playable: Playable): Promise<void> {
  if (playable.episode) await window.epikodi.podcasts.setPlayed(playable.episode.id, true);
}
