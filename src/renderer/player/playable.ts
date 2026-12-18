import type { MediaItem, MediaKind } from '../../shared/media';

// Tout ce que le lecteur sait jouer (média de la bibliothèque pour l'instant), sous une forme commune.
export interface Playable {
  key: string; // unique par contenu : "media:12"…
  kind: MediaKind;
  title: string;
  subtitle: string;
  src: string;
  artwork: string | null;
  duration: number | null;
  // Média de la bibliothèque : infos de codec pour les messages d'erreur.
  media: MediaItem | null;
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
    position: item.position,
    resumable: item.kind === 'video',
  };
}

// Version à jour d'un élément (la position enregistrée a pu changer depuis l'affichage de la liste).
export async function refreshPlayable(playable: Playable): Promise<Playable> {
  if (!playable.media) return playable;
  const item = await window.epikodi.library.get(playable.media.id);
  return item ? fromMedia(item) : playable;
}

// Enregistre la position de lecture (seuls les contenus "reprenables" la gardent).
export function savePlayablePosition(playable: Playable, seconds: number): void {
  if (playable.media && playable.resumable) void window.epikodi.library.savePosition(playable.media.id, seconds);
}
