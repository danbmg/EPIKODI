import { el, replace } from '../ui/dom';
import { icon, isIconName } from '../ui/icons';
import { fromPluginItem, type Playable } from '../player/playable';
import type { Player } from '../player/player';
import type { PluginItem, PluginView } from '../../shared/media';

export interface PluginItemsView {
  element: HTMLElement;
  reload(): Promise<void>;
  dispose(): void;
}

function itemCard(item: PluginItem, view: PluginView): HTMLElement {
  const artwork = item.artwork
    ? el('img', { src: item.artwork, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })
    : icon(isIconName(view.icon) ? view.icon : 'plugin');
  return el(
    'button',
    { type: 'button', class: 'plugin-item', 'data-item-id': item.id, title: `Play “${item.title}”` },
    el('div', { class: 'plugin-artwork' }, artwork, item.live ? el('span', { class: 'badge live' }, 'Live') : null),
    el(
      'div',
      { class: 'plugin-text' },
      el('div', { class: 'plugin-item-title' }, item.title),
      item.subtitle ? el('div', { class: 'plugin-item-subtitle' }, item.subtitle) : null,
      item.description ? el('div', { class: 'plugin-item-description' }, item.description) : null,
    ),
  );
}

// Liste des éléments d'une section ou d'une source de plugin : chargée à la demande, un clic lance la lecture.
export function pluginItemsView(view: PluginView, player: Player): PluginItemsView {
  const status = el('p', { class: 'status', role: 'status' });
  const grid = el('div', { class: 'plugin-grid' });
  const element = el('div', { class: 'plugin-items', 'data-view': view.key }, status, grid);
  let playables: Playable[] = [];
  let disposed = false;

  function markPlaying(): void {
    const playing = player.current()?.key;
    for (const node of grid.querySelectorAll<HTMLElement>('.plugin-item')) {
      node.classList.toggle('is-playing', playing === `plugin:${view.key}:${node.dataset.itemId}`);
    }
  }

  async function reload(): Promise<void> {
    status.classList.remove('error');
    status.textContent = 'Loading…';
    const result = await window.epikodi.plugins.items(view.key);
    if (disposed) return;
    if (!result.ok) {
      status.classList.add('error');
      status.textContent = result.error;
      grid.replaceChildren();
      return;
    }
    const items = result.value;
    status.textContent = items.length ? '' : 'Nothing to show here.';
    playables = items.map((item) => fromPluginItem(item, view));
    replace(
      grid,
      ...items.map((item, index) => {
        const card = itemCard(item, view);
        card.addEventListener('click', () => void player.play(playables[index], playables));
        return card;
      }),
    );
    markPlaying();
  }

  const stopWatching = player.onChange(markPlaying);
  return {
    element,
    reload,
    dispose: () => {
      disposed = true;
      stopWatching();
    },
  };
}
