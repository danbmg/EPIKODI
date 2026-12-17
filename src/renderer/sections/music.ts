import { el } from '../ui/dom';
import { formatDuration } from '../library/format';
import { renderLibraryView } from '../library/libraryView';
import type { Section } from './section';
import type { MediaItem } from '../../shared/media';

const unknown = (value: string | null) => value ?? el('span', { class: 'muted' }, '—');

function trackRow(item: MediaItem): HTMLTableRowElement {
  const duration =
    item.metadataStatus === 'error' ? el('span', { class: 'error-text', title: item.metadataError ?? '' }, 'Unreadable') : formatDuration(item.duration);
  return el(
    'tr',
    { class: 'track', 'data-id': item.id, tabindex: 0 },
    el('td', { class: 'track-title', title: item.title }, item.title),
    el('td', {}, unknown(item.artist)),
    el('td', {}, unknown(item.album)),
    el('td', { class: 'track-duration' }, duration),
  );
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
      renderItems: (items) =>
        el(
          'table',
          { class: 'track-table' },
          el(
            'thead',
            {},
            el('tr', {}, el('th', {}, 'Title'), el('th', {}, 'Artist'), el('th', {}, 'Album'), el('th', { class: 'track-duration' }, 'Duration')),
          ),
          el('tbody', {}, ...items.map(trackRow)),
        ),
    });
  },
};
