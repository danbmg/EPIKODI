import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { confirmDialog, promptDialog } from '../ui/confirm';
import { toast } from '../ui/toast';
import { formatDuration, plural } from '../library/format';
import { createPlaylist } from '../library/itemActions';
import { fromMedia } from '../player/playable';
import type { Section, SectionContext } from './section';
import type { Playlist, PlaylistEntry } from '../../shared/media';

// Playlist ouverte : conservée quand on change de section.
let openedId: number | null = null;

function describePlaylist(playlist: Playlist): string {
  const duration = formatDuration(playlist.duration);
  return [plural(playlist.itemCount, 'item'), duration].filter(Boolean).join(' · ');
}

// Section "Playlists" : liste des playlists, puis le détail de celle qu'on ouvre.
export const playlistsSection: Section = {
  id: 'playlists',
  label: 'Playlists',
  icon: 'playlist',
  render(container, context) {
    let disposed = false;

    async function showList(): Promise<void> {
      openedId = null;
      const playlists = await window.epikodi.playlists.list();
      if (disposed) return;
      const create = el('button', { type: 'button', class: 'button primary', id: 'new-playlist' }, icon('plus'), 'New playlist');
      create.addEventListener('click', async () => {
        const id = await createPlaylist();
        if (id !== null) void showPlaylist(id);
      });

      const cards = playlists.map((playlist) => {
        const card = el(
          'button',
          { type: 'button', class: 'playlist-card', 'data-playlist-id': playlist.id, title: playlist.name },
          el('span', { class: 'playlist-art' }, icon('playlist')),
          el('span', { class: 'playlist-name' }, playlist.name),
          el('span', { class: 'playlist-meta' }, describePlaylist(playlist)),
        );
        card.addEventListener('click', () => void showPlaylist(playlist.id));
        return card;
      });

      container.replaceChildren(
        el(
          'header',
          { class: 'section-header' },
          el('div', { class: 'section-title' }, el('h1', {}, 'Playlists'), el('span', { class: 'section-count' }, plural(playlists.length, 'playlist'))),
          create,
        ),
        cards.length > 0
          ? el('div', { class: 'playlist-grid', id: 'playlist-grid' }, ...cards)
          : el('div', { class: 'empty-state' }, el('p', {}, 'No playlists yet. Create one, then add songs or videos with their “…” menu.')),
      );
    }

    async function showPlaylist(id: number): Promise<void> {
      openedId = id;
      const [playlist, result] = await Promise.all([
        window.epikodi.playlists.list().then((all) => all.find((p) => p.id === id)),
        window.epikodi.playlists.entries(id),
      ]);
      if (disposed) return;
      if (!playlist || !result.ok) return showList(); // supprimée entre-temps
      const entries = result.value;
      const playables = () => entries.map((entry) => fromMedia(entry.item));

      const back = el('button', { type: 'button', class: 'button', id: 'playlist-back' }, icon('back'), 'All playlists');
      const play = el('button', { type: 'button', class: 'button primary', id: 'playlist-play', disabled: entries.length === 0 }, icon('play'), 'Play');
      const shuffle = el('button', { type: 'button', class: 'button', id: 'playlist-shuffle', disabled: entries.length === 0 }, icon('shuffle'), 'Shuffle');
      const rename = el('button', { type: 'button', class: 'button', id: 'playlist-rename' }, icon('edit'), 'Rename');
      const remove = el('button', { type: 'button', class: 'button', id: 'playlist-delete' }, icon('trash'), 'Delete');

      back.addEventListener('click', () => void showList());
      play.addEventListener('click', () => void context.player.playAll(playables(), { shuffle: false }));
      shuffle.addEventListener('click', () => void context.player.playAll(playables(), { shuffle: true }));
      rename.addEventListener('click', async () => {
        const name = await promptDialog('New name of the playlist', { value: playlist.name, confirmLabel: 'Rename' });
        if (name === null) return;
        const renamed = await window.epikodi.playlists.rename(id, name);
        if (!renamed.ok) toast(renamed.error, true);
        void showPlaylist(id);
      });
      remove.addEventListener('click', async () => {
        if (!(await confirmDialog(`Delete the playlist “${playlist.name}”? Its songs and videos stay in the library.`, 'Delete'))) return;
        const deleted = await window.epikodi.playlists.remove(id);
        if (!deleted.ok) toast(deleted.error, true);
        void showList();
      });

      container.replaceChildren(
        el('div', { class: 'section-back' }, back),
        el(
          'header',
          { class: 'section-header' },
          el('div', { class: 'section-title' }, el('h1', {}, playlist.name), el('span', { class: 'section-count', id: 'playlist-meta' }, describePlaylist(playlist))),
        ),
        el('div', { class: 'toolbar' }, play, shuffle, rename, remove),
        entries.length > 0
          ? entryTable(id, entries, context, () => void showPlaylist(id))
          : el('p', { class: 'empty-state' }, 'This playlist is empty. Add songs or videos with their “…” menu.'),
      );
      markPlaying();
    }

    function markPlaying(): void {
      const playing = String(context.player.currentMediaId());
      container.querySelectorAll<HTMLElement>('[data-id]').forEach((node) => node.classList.toggle('is-playing', node.dataset.id === playing));
    }

    // Les médias supprimés de la bibliothèque disparaissent des playlists : on recharge.
    const unsubscribe = window.epikodi.library.onChanged(() => void (openedId === null ? showList() : showPlaylist(openedId)));
    const stopWatchingPlayer = context.player.onChange(markPlaying);
    void (openedId === null ? showList() : showPlaylist(openedId));
    return () => {
      disposed = true;
      unsubscribe();
      stopWatchingPlayer();
    };
  },
};

function entryTable(playlistId: number, entries: PlaylistEntry[], context: SectionContext, refresh: () => void): HTMLElement {
  const playables = entries.map((entry) => fromMedia(entry.item));
  const rows = entries.map((entry, index) => {
    const { item } = entry;
    const up = el('button', { type: 'button', class: 'icon-button', title: 'Move up', disabled: index === 0 }, icon('up'));
    const down = el('button', { type: 'button', class: 'icon-button', title: 'Move down', disabled: index === entries.length - 1 }, icon('down'));
    const remove = el('button', { type: 'button', class: 'icon-button', title: 'Remove from the playlist', 'data-action': 'remove' }, icon('close'));
    const moveTo = (to: number) => async (event: Event) => {
      event.stopPropagation();
      await window.epikodi.playlists.moveEntry(playlistId, entry.entryId, to);
      refresh();
    };
    up.addEventListener('click', moveTo(index - 1));
    down.addEventListener('click', moveTo(index + 1));
    remove.addEventListener('click', async (event) => {
      event.stopPropagation();
      await window.epikodi.playlists.removeEntry(playlistId, entry.entryId);
      refresh();
    });

    const row = el(
      'tr',
      { class: 'track', 'data-id': item.id, 'data-entry-id': entry.entryId, tabindex: 0 },
      el('td', { class: 'track-index' }, index + 1),
      el('td', { class: 'track-title', title: item.title }, item.title),
      el('td', {}, item.kind === 'video' ? el('span', { class: 'muted' }, 'Video') : (item.artist ?? el('span', { class: 'muted' }, '—'))),
      el('td', { class: 'track-duration' }, formatDuration(item.duration)),
      el('td', { class: 'track-actions wide' }, up, down, remove),
    );
    const play = () => void context.player.playAll(playables, { start: index });
    row.addEventListener('click', play);
    row.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') play();
    });
    return row;
  });
  return el(
    'table',
    { class: 'track-table', id: 'playlist-entries' },
    el(
      'thead',
      {},
      el('tr', {}, el('th', { class: 'track-index' }, '#'), el('th', {}, 'Title'), el('th', {}, 'Artist'), el('th', { class: 'track-duration' }, 'Duration'), el('th', { class: 'track-actions wide' })),
    ),
    el('tbody', {}, ...rows),
  );
}
