import { byId, el } from '../ui/dom';
import { icon } from '../ui/icons';
import { formatDuration, plural } from '../library/format';
import type { Player } from './player';
import type { Playable } from './playable';
import type { QueueEntry } from './queue';

// Panneau latéral "File de lecture" : élément en cours, éléments à venir, retrait et saut.
export function createQueuePanel(player: Player): void {
  const panel = byId('queue-panel');
  const toggleButton = byId<HTMLButtonElement>('btn-queue');
  const now = el('div', { class: 'queue-now', id: 'queue-now' });
  const list = el('ol', { class: 'queue-list', id: 'queue-list' });
  const count = el('span', { class: 'muted', id: 'queue-count' });
  const clear = el('button', { type: 'button', class: 'button small', id: 'queue-clear' }, 'Clear');
  const close = el('button', { type: 'button', class: 'icon-button', title: 'Close' }, icon('close'));

  panel.append(
    el('header', { class: 'queue-header' }, el('h2', {}, 'Play queue'), close),
    el('h3', { class: 'queue-heading' }, 'Now playing'),
    now,
    el('div', { class: 'queue-heading-row' }, el('h3', { class: 'queue-heading' }, 'Up next ', count), clear),
    list,
  );

  function row(entry: QueueEntry<Playable>, isCurrent: boolean): HTMLElement {
    const { item } = entry;
    const node: HTMLElement = el(
      isCurrent ? 'div' : 'li',
      { class: `queue-item${isCurrent ? ' is-current' : ''}`, 'data-entry-id': entry.id, tabindex: isCurrent ? undefined : 0 },
      el('span', { class: 'queue-item-text' }, el('span', { class: 'queue-item-title' }, item.title), el('span', { class: 'queue-item-subtitle' }, item.subtitle)),
      el('span', { class: 'queue-item-duration' }, formatDuration(item.duration)),
    );
    if (!isCurrent) {
      const remove = el('button', { type: 'button', class: 'icon-button queue-remove', title: 'Remove from the queue' }, icon('close'));
      remove.addEventListener('click', (event) => {
        event.stopPropagation();
        player.removeFromQueue(entry.id);
      });
      node.append(remove);
      node.addEventListener('click', () => void player.jump(entry.id));
      node.addEventListener('keydown', (event: KeyboardEvent) => {
        if (event.key === 'Enter') void player.jump(entry.id);
      });
    }
    return node;
  }

  function render(): void {
    const state = player.queueState();
    now.replaceChildren(state.current ? row(state.current, true) : el('p', { class: 'muted' }, 'Nothing playing.'));
    list.replaceChildren(...state.upcoming.map((entry) => row(entry, false)));
    if (state.upcoming.length === 0) list.append(el('li', { class: 'queue-empty muted' }, 'Nothing else in the queue.'));
    count.textContent = state.upcoming.length > 0 ? `· ${plural(state.upcoming.length, 'item')}` : '';
    clear.disabled = state.upcoming.length === 0;
  }

  function show(visible: boolean): void {
    panel.hidden = !visible;
    toggleButton.setAttribute('aria-pressed', String(visible));
    if (visible) render();
  }

  toggleButton.addEventListener('click', () => show(panel.hidden));
  close.addEventListener('click', () => show(false));
  clear.addEventListener('click', () => player.clearQueue());
  player.onChange(() => {
    if (!panel.hidden) render();
  });
  show(false);
}
