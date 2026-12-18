import type { MediaItem } from '../../shared/media';

// En dessous de 5 s, ou à moins de 5 s de la fin, il n'y a rien à reprendre.
export const RESUME_MARGIN = 5;

// Position à proposer à la reprise, ou null s'il vaut mieux repartir du début.
export function resumePoint(position: number, duration: number | null): number | null {
  if (!Number.isFinite(position) || position < RESUME_MARGIN) return null;
  if (duration !== null && Number.isFinite(duration) && position > duration - RESUME_MARGIN) return null;
  return position;
}

type Describable = Pick<MediaItem, 'title' | 'path' | 'videoCodec' | 'audioCodec' | 'metadataStatus'>;

function formatName(item: Describable): string {
  const codecs = [item.videoCodec, item.audioCodec].filter(Boolean).join(' / ');
  const extension = item.path.split('.').pop()?.toUpperCase() ?? '?';
  return codecs ? `${extension}, ${codecs}` : extension;
}

// Codes de MediaError (https://developer.mozilla.org/docs/Web/API/MediaError/code).
const MEDIA_ERR_NETWORK = 2;
const MEDIA_ERR_DECODE = 3;

// Message clair à afficher quand le lecteur ne peut pas lire un fichier.
export function describePlaybackError(item: Describable, code: number | undefined, fileMissing: boolean): string {
  if (fileMissing) return `“${item.title}” could not be found. The file may have been moved or deleted — try rescanning its source.`;
  if (code === MEDIA_ERR_NETWORK) return `“${item.title}” could not be read from the disk.`;
  // ffprobe n'avait déjà rien pu lire dans ce fichier.
  if (item.metadataStatus === 'error') return `“${item.title}” cannot be played: the file is unreadable or corrupted.`;
  if (code === MEDIA_ERR_DECODE) return `“${item.title}” could not be decoded (${formatName(item)}). The file may be corrupted.`;
  return `“${item.title}” cannot be played: this format (${formatName(item)}) is not supported.`;
}

// Le conteneur est lisible mais pas la piste vidéo : sans ce message on aurait un écran noir avec du son.
export function describeUnsupportedVideo(item: Describable): string {
  return `“${item.title}” cannot be played: its video codec (${item.videoCodec ?? 'unknown'}) is not supported.`;
}

// Message clair pour un contenu distant (épisode de podcast, flux) qui ne peut pas être lu.
export function describeStreamError(title: string, code: number | undefined): string {
  if (code === MEDIA_ERR_NETWORK) return `“${title}” could not be downloaded. Check your internet connection and try again.`;
  if (code === MEDIA_ERR_DECODE) return `“${title}” could not be decoded. The file may be damaged.`;
  return `“${title}” cannot be played: the address is unreachable or its format is not supported.`;
}
