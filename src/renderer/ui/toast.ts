import { el } from './dom';

// Message court en bas de l'écran ("Ajouté à la file"…), qui disparaît tout seul.
export function toast(message: string, isError = false): void {
  let area = document.getElementById('toasts');
  if (!area) {
    area = el('div', { id: 'toasts', class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(area);
  }
  const node = el('div', { class: `toast${isError ? ' error' : ''}` }, message);
  area.append(node);
  setTimeout(() => node.classList.add('leaving'), 2600);
  setTimeout(() => node.remove(), 3000);
}
