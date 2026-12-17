import type { MediaItem } from '../../shared/media';

export type SortKey = 'name' | 'added' | 'duration';
export type SortDirection = 'asc' | 'desc';

export interface LibraryQuery {
  search: string;
  sort: SortKey;
  direction: SortDirection;
}

export const DEFAULT_QUERY: LibraryQuery = { search: '', sort: 'name', direction: 'asc' };

// Minuscules et sans accents : "Éléphant" est trouvé en tapant "elephant".
export function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const byName = (a: MediaItem, b: MediaItem) => collator.compare(a.title, b.title) || a.id - b.id;

// Les durées inconnues restent toujours en fin de liste, quel que soit le sens du tri.
function compare(a: MediaItem, b: MediaItem, sort: SortKey): number {
  switch (sort) {
    case 'name':
      return byName(a, b);
    case 'added':
      return a.addedAt - b.addedAt || byName(a, b);
    case 'duration':
      return (a.duration ?? 0) - (b.duration ?? 0) || byName(a, b);
  }
}

// Filtre par titre puis trie. Ne modifie pas la liste reçue.
export function applyQuery(items: readonly MediaItem[], query: LibraryQuery): MediaItem[] {
  const search = normalize(query.search);
  const matching = search ? items.filter((item) => normalize(item.title).includes(search)) : [...items];
  const sign = query.direction === 'asc' ? 1 : -1;
  const known = matching.filter((item) => query.sort !== 'duration' || item.duration !== null);
  const unknown = matching.filter((item) => query.sort === 'duration' && item.duration === null);
  return [...known.sort((a, b) => sign * compare(a, b, query.sort)), ...unknown.sort(byName)];
}
