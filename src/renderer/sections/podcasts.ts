import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { confirmDialog, promptDialog } from '../ui/confirm';
import { formatDuration, plural } from '../library/format';
import { fromEpisode } from '../player/playable';
import type { Section, SectionContext } from './section';
import type { Episode, Podcast } from '../../shared/media';

// Podcast ouvert : conservé quand on change de section.
let openedId: number | null = null;

export function formatDate(timestamp: number | null): string {
  if (timestamp === null) return '';
  return new Date(timestamp).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

// Image distante (pochette du podcast) avec repli sur une icône si elle ne charge pas.
function artwork(url: string | null, className: string): HTMLElement {
  const placeholder = () => el('span', { class: `${className} artwork-placeholder` }, icon('podcasts'));
  if (!url) return placeholder();
  const image = el('img', { class: className, src: url, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
  image.addEventListener('error', () => image.replaceWith(placeholder()));
  return image;
}

function describePodcast(podcast: Podcast): string {
  const parts = [plural(podcast.episodeCount, 'episode')];
  if (podcast.unplayedCount > 0 && podcast.unplayedCount < podcast.episodeCount) parts.push(`${podcast.unplayedCount} unplayed`);
  return parts.join(' · ');
}

// Section "Podcasts" : abonnements par flux RSS, puis les épisodes du podcast ouvert.
export const podcastsSection: Section = {
  id: 'podcasts',
  label: 'Podcasts',
  icon: 'podcasts',
  render(container, context) {
    let disposed = false;
    let refreshView: () => void = () => {};

    async function showList(message = '', isError = false): Promise<void> {
      openedId = null;
      refreshView = () => void showList();
      const podcasts = await window.epikodi.podcasts.list();
      if (disposed) return;
      const add = el('button', { type: 'button', class: 'button primary', id: 'add-podcast' }, icon('plus'), 'Add podcast');
      const status = el('p', { class: `status${isError ? ' error' : ''}`, role: 'status', id: 'podcasts-status' }, message);
      add.addEventListener('click', async () => {
        const url = await promptDialog('Address of the podcast RSS feed', { confirmLabel: 'Subscribe', placeholder: 'https://example.com/feed.xml' });
        if (url === null) return;
        status.textContent = 'Loading the feed…';
        status.classList.remove('error');
        container.classList.add('busy');
        const result = await window.epikodi.podcasts.add(url);
        container.classList.remove('busy');
        if (disposed) return;
        if (result.ok) void showPodcast(result.value.id);
        else void showList(result.error, true);
      });

      const cards = podcasts.map((podcast) => {
        const card = el(
          'button',
          { type: 'button', class: 'podcast-card', 'data-podcast-id': podcast.id, title: podcast.title },
          artwork(podcast.imageUrl, 'podcast-art'),
          el('span', { class: 'podcast-name' }, podcast.title),
          el('span', { class: 'podcast-meta' }, podcast.author ?? ''),
          el('span', { class: 'podcast-meta' }, describePodcast(podcast)),
        );
        card.addEventListener('click', () => void showPodcast(podcast.id));
        return card;
      });

      container.replaceChildren(
        el(
          'header',
          { class: 'section-header' },
          el('div', { class: 'section-title' }, el('h1', {}, 'Podcasts'), el('span', { class: 'section-count' }, plural(podcasts.length, 'podcast'))),
          add,
        ),
        status,
        cards.length > 0
          ? el('div', { class: 'podcast-grid', id: 'podcast-grid' }, ...cards)
          : el('div', { class: 'empty-state' }, el('p', {}, 'No podcasts yet. Click “Add podcast” and paste the address of its RSS feed.')),
      );
    }

    async function showPodcast(id: number, message = '', isError = false): Promise<void> {
      openedId = id;
      refreshView = () => void showPodcast(id);
      const [podcast, episodes] = await Promise.all([
        window.epikodi.podcasts.list().then((all) => all.find((p) => p.id === id)),
        window.epikodi.podcasts.episodes(id),
      ]);
      if (disposed) return;
      if (!podcast) return showList();

      const back = el('button', { type: 'button', class: 'button', id: 'podcast-back' }, icon('back'), 'All podcasts');
      const refresh = el('button', { type: 'button', class: 'button', id: 'podcast-refresh' }, icon('refresh'), 'Refresh');
      const remove = el('button', { type: 'button', class: 'button', id: 'podcast-remove' }, icon('trash'), 'Unsubscribe');
      const status = el('p', { class: `status${isError ? ' error' : ''}`, role: 'status', id: 'podcast-status' }, message);

      back.addEventListener('click', () => void showList());
      refresh.addEventListener('click', async () => {
        status.textContent = 'Refreshing…';
        status.classList.remove('error');
        container.classList.add('busy');
        const result = await window.epikodi.podcasts.refresh(id);
        container.classList.remove('busy');
        if (disposed) return;
        if (result.ok) void showPodcast(id, result.value.added > 0 ? `${plural(result.value.added, 'new episode')}.` : 'No new episodes.');
        else void showPodcast(id, result.error, true);
      });
      remove.addEventListener('click', async () => {
        if (!(await confirmDialog(`Unsubscribe from “${podcast.title}”?`, 'Unsubscribe'))) return;
        const result = await window.epikodi.podcasts.remove(id);
        void showList(result.ok ? '' : result.error, !result.ok);
      });

      container.replaceChildren(
        el('div', { class: 'section-back' }, back),
        el(
          'header',
          { class: 'podcast-header' },
          artwork(podcast.imageUrl, 'podcast-cover'),
          el(
            'div',
            { class: 'podcast-info' },
            el('h1', {}, podcast.title),
            podcast.author ? el('p', { class: 'podcast-author' }, podcast.author) : null,
            podcast.description ? el('p', { class: 'podcast-description' }, podcast.description) : null,
            el('div', { class: 'toolbar' }, refresh, remove),
          ),
        ),
        status,
        episodes.length > 0
          ? el('ol', { class: 'episode-list', id: 'episode-list' }, ...episodes.map((episode) => episodeRow(episode, podcast, context, refreshView)))
          : el('p', { class: 'empty-state' }, 'This feed has no episodes yet.'),
      );
      markPlaying();
    }

    function markPlaying(): void {
      const playing = context.player.current()?.key;
      container.querySelectorAll<HTMLElement>('[data-episode-id]').forEach((node) => {
        node.classList.toggle('is-playing', playing === `episode:${node.dataset.episodeId}`);
      });
    }

    // Un épisode qui finit est marqué lu : on rafraîchit la liste affichée.
    const stopWatchingPlayer = context.player.onChange(() => {
      if (openedId !== null) refreshView();
      else markPlaying();
    });
    void (openedId === null ? showList() : showPodcast(openedId));
    return () => {
      disposed = true;
      stopWatchingPlayer();
    };
  },
};

function episodeRow(episode: Episode, podcast: Podcast, context: SectionContext, refresh: () => void): HTMLElement {
  const remaining = episode.duration && episode.position > 0 ? episode.duration - episode.position : null;
  const progress = episode.played
    ? el('span', { class: 'episode-badge' }, 'Played')
    : remaining !== null
      ? el('span', { class: 'episode-badge progress' }, `${formatDuration(remaining)} left`)
      : null;
  const toggle = el(
    'button',
    { type: 'button', class: 'icon-button', 'data-action': 'toggle-played', title: episode.played ? 'Mark as unplayed' : 'Mark as played' },
    icon(episode.played ? 'refresh' : 'check'),
  );
  toggle.addEventListener('click', async (event) => {
    event.stopPropagation();
    await window.epikodi.podcasts.setPlayed(episode.id, !episode.played);
    refresh();
  });

  const row = el(
    'li',
    { class: `episode${episode.played ? ' is-played' : ''}`, 'data-episode-id': episode.id, tabindex: 0 },
    el('span', { class: 'episode-play' }, icon('play')),
    el(
      'span',
      { class: 'episode-text' },
      el('span', { class: 'episode-title' }, episode.title),
      el('span', { class: 'episode-meta' }, [formatDate(episode.publishedAt), formatDuration(episode.duration)].filter(Boolean).join(' · ')),
      episode.description ? el('span', { class: 'episode-description' }, episode.description) : null,
    ),
    progress,
    toggle,
  );
  const play = () => {
    const playable = fromEpisode(episode, podcast);
    void context.player.play(playable, [playable]);
  };
  row.addEventListener('click', play);
  row.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') play();
  });
  return row;
}
