import { el, replace } from '../ui/dom';
import { icon } from '../ui/icons';
import { promptDialog } from '../ui/confirm';
import { formatDuration } from '../library/format';
import { attachMediaMenu } from '../library/itemActions';
import { fromMedia } from '../player/playable';
import { resumePoint } from '../player/playback';
import type { SectionContext } from './section';
import type { MediaItem, MovieInfo } from '../../shared/media';

export function formatSize(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(unit === 0 || value >= 10 ? 0 : 1)} ${units[unit]}`;
}

// "2h 16m" / "45m".
export function formatRuntime(minutes: number | null): string {
  if (!minutes) return '';
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}h ${String(minutes % 60).padStart(2, '0')}m` : `${minutes}m`;
}

function fileFacts(item: MediaItem): [string, string][] {
  const facts: [string, string][] = [];
  if (item.duration) facts.push(['Duration', formatDuration(item.duration)]);
  if (item.width && item.height) facts.push(['Resolution', `${item.width} × ${item.height}`]);
  const codecs = [item.videoCodec, item.audioCodec].filter(Boolean).join(' / ');
  if (codecs) facts.push(['Codecs', codecs]);
  facts.push(['Size', formatSize(item.size)], ['Added', new Date(item.addedAt).toLocaleDateString('en-US', { dateStyle: 'medium' })], ['File', item.path]);
  return facts;
}

// Fiche d'une vidéo : infos du fichier, puis affiche, synopsis, année et note venant de TheMovieDB.
export function renderVideoDetails(container: HTMLElement, context: SectionContext, id: number, back: () => void): () => void {
  let disposed = false;

  async function render(): Promise<void> {
    const item = await window.epikodi.library.get(id);
    if (disposed) return;
    if (!item) return back();

    const backButton = el('button', { type: 'button', class: 'button', id: 'video-back' }, icon('back'), 'Videos');
    backButton.addEventListener('click', back);
    const resume = resumePoint(item.position, item.duration);
    const play = el('button', { type: 'button', class: 'button primary', id: 'details-play' }, icon('play'), resume ? `Resume from ${formatDuration(resume)}` : 'Play');
    play.addEventListener('click', () => {
      const playable = fromMedia(item);
      void context.player.play(playable, [playable]);
    });
    const actions = el('div', { class: 'toolbar details-actions' }, play);
    actions.append(attachMediaMenu(actions, () => [item], context.player));

    const backdrop = el('div', { class: 'details-backdrop' });
    if (item.thumbnail) backdrop.style.backgroundImage = `url("epikodi://thumb/${item.id}?v=${item.mtime}")`;
    const poster = el('div', { class: 'details-poster' }, item.thumbnail ? el('img', { src: `epikodi://thumb/${item.id}?v=${item.mtime}`, alt: '' }) : icon('videos'));
    const title = el('h1', { id: 'details-title' }, item.title);
    const subtitle = el('p', { class: 'details-subtitle', id: 'details-subtitle' });
    const facts = el('div', { class: 'details-facts', id: 'details-facts' });
    const tmdb = el('div', { class: 'details-tmdb', id: 'movie-info' }, el('p', { class: 'muted' }, 'Looking up TheMovieDB…'));

    container.replaceChildren(
      el(
        'article',
        { class: 'details', 'data-id': item.id },
        backdrop,
        el('div', { class: 'section-back' }, backButton),
        el('div', { class: 'details-main' }, poster, el('div', { class: 'details-text' }, title, subtitle, facts, actions, tmdb)),
        el(
          'dl',
          { class: 'details-file' },
          ...fileFacts(item).flatMap(([label, value]) => [el('dt', {}, label), el('dd', { title: value }, value)]),
        ),
      ),
    );

    // Recherche (ou cache) TheMovieDB ; `query` = titre saisi par l'utilisateur.
    async function loadMovie(query?: string): Promise<void> {
      tmdb.replaceChildren(el('p', { class: 'muted' }, 'Looking up TheMovieDB…'));
      const result = await window.epikodi.movies.lookup(id, query);
      if (disposed) return;
      if (!result.ok) return showError(result.error);
      showMovie(result.value);
    }

    function searchButton(label: string, current: string): HTMLButtonElement {
      const button = el('button', { type: 'button', class: 'button', id: 'movie-search' }, icon('search'), label);
      button.addEventListener('click', async () => {
        const query = await promptDialog('Title to search on TheMovieDB', { value: current, confirmLabel: 'Search' });
        if (query !== null) void loadMovie(query);
      });
      return button;
    }

    function showError(message: string): void {
      const settings = el('button', { type: 'button', class: 'button', id: 'details-settings' }, icon('settings'), 'Open Settings');
      settings.addEventListener('click', () => context.navigate('settings'));
      replace(
        tmdb,
        el('p', { class: 'status error', id: 'movie-status' }, message),
        /Settings/.test(message) ? settings : null,
      );
    }

    function showMovie(info: MovieInfo): void {
      if (!info.found) {
        tmdb.replaceChildren(
          el('p', { class: 'muted', id: 'movie-status' }, `No match on TheMovieDB for “${info.query}”.`),
          searchButton('Search with another title', info.query),
        );
        return;
      }
      if (info.title) title.textContent = info.title;
      subtitle.textContent = info.title && info.title !== item!.title ? item!.title : '';
      replace(
        facts,
        ...[
          info.year ? el('span', { class: 'fact', id: 'movie-year' }, String(info.year)) : null,
          info.rating !== null
            ? el('span', { class: 'fact rating', id: 'movie-rating', title: `${info.voteCount?.toLocaleString('en-US')} votes` }, `★ ${info.rating.toFixed(1)}`)
            : null,
          info.runtime ? el('span', { class: 'fact' }, formatRuntime(info.runtime)) : null,
          ...info.genres.map((genre) => el('span', { class: 'fact genre' }, genre)),
        ],
      );
      if (info.posterUrl) {
        const image = el('img', { src: info.posterUrl, alt: `Poster of ${info.title}`, id: 'movie-poster', referrerpolicy: 'no-referrer' });
        image.addEventListener('load', () => poster.replaceChildren(image));
      }
      if (info.backdropUrl) {
        const preload = new Image();
        preload.addEventListener('load', () => (backdrop.style.backgroundImage = `url("${info.backdropUrl}")`));
        preload.src = info.backdropUrl;
      }
      replace(
        tmdb,
        info.tagline ? el('p', { class: 'details-tagline' }, info.tagline) : null,
        el('p', { class: 'details-overview', id: 'movie-overview' }, info.overview ?? 'No synopsis available.'),
        el('p', { class: 'details-credit muted' }, 'Movie information from TheMovieDB. ', searchButton('Wrong movie?', info.query)),
      );
    }

    void loadMovie();
  }

  void render();
  return () => {
    disposed = true;
  };
}
