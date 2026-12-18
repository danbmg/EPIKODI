import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { formatDuration } from '../library/format';
import { renderLibraryView } from '../library/libraryView';
import { attachMediaMenu } from '../library/itemActions';
import type { Player } from '../player/player';
import type { Section } from './section';
import type { MediaItem } from '../../shared/media';

function thumbnail(item: MediaItem): HTMLElement {
  if (item.thumbnail) {
    // `v` change quand le fichier change : force le rechargement d'une miniature régénérée.
    return el('img', { class: 'thumb-image', src: `epikodi://thumb/${item.id}?v=${item.mtime}`, alt: '', loading: 'lazy' });
  }
  return el('div', { class: 'thumb-placeholder' }, icon('videos'));
}

function badge(item: MediaItem): HTMLElement | null {
  if (item.metadataStatus === 'error') return el('span', { class: 'badge error', title: item.metadataError ?? '' }, 'Unreadable');
  if (item.metadataStatus === 'pending') return el('span', { class: 'badge' }, 'Reading…');
  const duration = formatDuration(item.duration);
  return duration ? el('span', { class: 'badge' }, duration) : null;
}

function videoCard(item: MediaItem, play: (item: MediaItem) => void, player: Player): HTMLElement {
  const card = el(
    'button',
    { type: 'button', class: 'media-card', 'data-id': item.id, title: item.title },
    el('div', { class: 'media-thumb' }, thumbnail(item), badge(item)),
    el('div', { class: 'media-title' }, item.title),
  );
  card.addEventListener('click', () => play(item));
  const tile = el('div', { class: 'media-tile' }, card);
  tile.append(attachMediaMenu(tile, () => [item], player));
  return tile;
}

export const videosSection: Section = {
  id: 'videos',
  label: 'Videos',
  icon: 'videos',
  render(container, context) {
    return renderLibraryView(container, context, {
      kind: 'video',
      title: 'Videos',
      noun: 'video',
      renderItems: (items, play, player) => el('div', { class: 'video-grid' }, ...items.map((item) => videoCard(item, play, player))),
    });
  },
};
