import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { plural } from './format';
import { applyQuery, DEFAULT_QUERY, type LibraryQuery, type SortKey } from './query';
import { fromMedia } from '../player/playable';
import type { Player } from '../player/player';
import type { SectionContext } from '../sections/section';
import type { MediaItem, MediaKind } from '../../shared/media';

export interface LibraryViewOptions {
  kind: MediaKind;
  title: string;
  noun: string; // "video", "song"… pour les compteurs et messages
  // Dessine les éléments filtrés et triés. `play` lance un élément avec la liste affichée comme file.
  renderItems(items: MediaItem[], play: (item: MediaItem) => void, player: Player): HTMLElement;
}

// La recherche et le tri de chaque section sont conservés quand on change de section.
const queries = new Map<MediaKind, LibraryQuery>();

const SORT_LABELS: Record<SortKey, string> = { name: 'Name', added: 'Date added', duration: 'Duration' };

// Vue commune aux sections Vidéos et Musique : barre de recherche, tri et liste des résultats.
export function renderLibraryView(container: HTMLElement, context: SectionContext, options: LibraryViewOptions): () => void {
  const query = queries.get(options.kind) ?? { ...DEFAULT_QUERY };
  queries.set(options.kind, query);
  let items: MediaItem[] = [];
  let loaded = false;

  const count = el('span', { class: 'section-count', id: 'library-count' });
  const search = el('input', {
    type: 'search',
    class: 'search-input',
    id: 'library-search',
    placeholder: 'Search by title',
    'aria-label': 'Search by title',
    value: query.search,
  });
  const sort = el(
    'select',
    { class: 'select', id: 'library-sort', 'aria-label': 'Sort by' },
    ...Object.entries(SORT_LABELS).map(([value, label]) => el('option', { value, selected: value === query.sort }, label)),
  );
  const direction = el('button', { type: 'button', class: 'button', id: 'library-direction' });
  const results = el('div', { class: 'library-results', id: 'library-results' });

  container.append(
    el('header', { class: 'section-header' }, el('div', { class: 'section-title' }, el('h1', {}, options.title), count)),
    el(
      'div',
      { class: 'toolbar' },
      el('label', { class: 'search' }, icon('search'), search),
      el('label', { class: 'sort' }, 'Sort by', sort),
      direction,
    ),
    results,
  );

  function renderDirection(): void {
    direction.textContent = query.direction === 'asc' ? '↑ Ascending' : '↓ Descending';
    direction.title = 'Change the sort order';
  }

  function renderResults(): void {
    renderDirection();
    count.textContent = loaded ? plural(items.length, options.noun) : '';
    if (!loaded) return;

    if (items.length === 0) {
      const goToSources = el('button', { type: 'button', class: 'button primary' }, icon('folder'), 'Add a folder');
      goToSources.addEventListener('click', () => context.navigate('sources'));
      results.replaceChildren(
        el('div', { class: 'empty-state' }, el('p', {}, `No ${options.noun}s yet. Add a folder in Sources to scan your media.`), goToSources),
      );
      return;
    }
    const visible = applyQuery(items, query);
    const play = (item: MediaItem) => void context.player.play(fromMedia(item), visible.map(fromMedia));
    results.replaceChildren(
      visible.length > 0
        ? options.renderItems(visible, play, context.player)
        : el('p', { class: 'empty-state' }, `No ${options.noun} matches “${query.search.trim()}”.`),
    );
    markPlaying();
  }

  // Met en évidence l'élément en cours de lecture.
  function markPlaying(): void {
    const playing = String(context.player.currentMediaId());
    results.querySelectorAll<HTMLElement>('[data-id]').forEach((node) => {
      node.classList.toggle('is-playing', node.dataset.id === playing);
    });
  }

  async function load(): Promise<void> {
    items = await window.epikodi.library.list(options.kind);
    loaded = true;
    renderResults();
  }

  search.addEventListener('input', () => {
    query.search = search.value;
    renderResults();
  });
  sort.addEventListener('change', () => {
    query.sort = sort.value as SortKey;
    renderResults();
  });
  direction.addEventListener('click', () => {
    query.direction = query.direction === 'asc' ? 'desc' : 'asc';
    renderResults();
  });

  // La bibliothèque change souvent pendant la lecture des métadonnées : on regroupe les rechargements.
  let reloadTimer: number | undefined;
  const unsubscribe = window.epikodi.library.onChanged(() => {
    window.clearTimeout(reloadTimer);
    reloadTimer = window.setTimeout(() => void load(), 250);
  });

  const stopWatchingPlayer = context.player.onChange(markPlaying);
  renderResults();
  void load();
  return () => {
    unsubscribe();
    stopWatchingPlayer();
    window.clearTimeout(reloadTimer);
  };
}
