import { el } from '../ui/dom';
import { formatDuration } from '../library/format';
import { renderLibraryView } from '../library/libraryView';
import { attachMediaMenu } from '../library/itemActions';
import type { Player } from '../player/player';
import type { Section } from './section';
import type { MediaItem } from '../../shared/media';

const unknown = (value: string | null) => value ?? el('span', { class: 'muted' }, '—');

function trackRow(item: MediaItem, play: (item: MediaItem) => void, player: Player): HTMLTableRowElement {
  const duration =
    item.metadataStatus === 'error' ? el('span', { class: 'error-text', title: item.metadataError ?? '' }, 'Unreadable') : formatDuration(item.duration);
  const row = el(
    'tr',
    { class: 'track', 'data-id': item.id, tabindex: 0 },
    el('td', { class: 'track-title', title: item.title }, item.title),
    el('td', {}, unknown(item.artist)),
    el('td', {}, unknown(item.album)),
    el('td', { class: 'track-duration' }, duration),
  );
  row.append(el('td', { class: 'track-actions' }, attachMediaMenu(row, () => [item], player)));
  row.addEventListener('click', () => play(item));
  row.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') play(item);
  });
  return row;
}

export const musicSection: Section = {
  id: 'music',
  label: 'Music',
  icon: 'music',
  render(container, context) {
    return renderLibraryView(container, context, {
      kind: 'audio',
      title: 'Music',
      noun: 'song',
      renderItems: (items, play, player) =>
        el(
          'table',
          { class: 'track-table' },
          el(
            'thead',
            {},
            el('tr', {}, el('th', {}, 'Title'), el('th', {}, 'Artist'), el('th', {}, 'Album'), el('th', { class: 'track-duration' }, 'Duration'), el('th', { class: 'track-actions' })),
          ),
          el('tbody', {}, ...items.map((item) => trackRow(item, play, player))),
        ),
    });
  },
};
