import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { formatDuration } from '../library/format';
import { renderLibraryView } from '../library/libraryView';
import { attachMediaMenu } from '../library/itemActions';
import { renderVideoDetails } from './videoDetails';
import type { Player } from '../player/player';
import type { Section } from './section';
import type { MediaItem } from '../../shared/media';

// Vidéo dont la fiche est ouverte : conservée quand on change de section.
let openedId: number | null = null;
let gridScroll = 0;

export function thumbnail(item: MediaItem): HTMLElement {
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

// Carte d'une vidéo : un clic ouvre sa fiche, le bouton ▶ la lance directement.
function videoCard(item: MediaItem, play: (item: MediaItem) => void, open: (item: MediaItem) => void, player: Player): HTMLElement {
  const card = el(
    'button',
    { type: 'button', class: 'media-card', 'data-id': item.id, title: item.title },
    el('div', { class: 'media-thumb' }, thumbnail(item), badge(item)),
    el('div', { class: 'media-title' }, item.title),
  );
  card.addEventListener('click', () => open(item));
  const playButton = el('button', { type: 'button', class: 'card-play', title: `Play “${item.title}”` }, icon('play'));
  playButton.addEventListener('click', () => play(item));
  const tile = el('div', { class: 'media-tile' }, card, playButton);
  tile.append(attachMediaMenu(tile, () => [item], player));
  return tile;
}

export const videosSection: Section = {
  id: 'videos',
  label: 'Videos',
  icon: 'videos',
  render(container, context) {
    let cleanup: () => void = () => {};

    function showGrid(): void {
      cleanup();
      openedId = null;
      container.replaceChildren();
      cleanup = renderLibraryView(container, context, {
        kind: 'video',
        title: 'Videos',
        noun: 'video',
        renderItems: (items, play, player) =>
          el('div', { class: 'video-grid' }, ...items.map((item) => videoCard(item, play, (video) => showDetails(video.id), player))),
      });
      requestAnimationFrame(() => (container.scrollTop = gridScroll));
    }

    function showDetails(id: number): void {
      if (openedId === null) gridScroll = container.scrollTop;
      cleanup();
      openedId = id;
      container.replaceChildren();
      container.scrollTop = 0;
      cleanup = renderVideoDetails(container, context, id, showGrid);
    }

    if (openedId === null) showGrid();
    else showDetails(openedId);
    return () => cleanup();
  },
};
