import { el } from './dom';
import { icon, type IconName } from './icons';

export interface MenuItem {
  label: string;
  icon?: IconName;
  danger?: boolean;
  action(): void;
}

let closeOpenMenu: (() => void) | null = null;

// Petit menu contextuel (clic droit ou bouton "…"). Se ferme au clic ailleurs, avec Échap ou au défilement.
export function openMenu(items: MenuItem[], at: { x: number; y: number } | HTMLElement): void {
  closeOpenMenu?.();
  const menu = el('div', { class: 'menu', role: 'menu' });
  const buttons = items.map((item) => {
    const button = el(
      'button',
      { type: 'button', class: `menu-item${item.danger ? ' danger' : ''}`, role: 'menuitem' },
      item.icon ? icon(item.icon) : null,
      item.label,
    );
    button.addEventListener('click', () => {
      close();
      item.action();
    });
    return button;
  });
  menu.append(...buttons);
  document.body.append(menu);

  // Position : sous le bouton, ou au pointeur ; recadrée pour rester dans la fenêtre.
  const { width, height } = menu.getBoundingClientRect();
  const point = at instanceof HTMLElement ? anchorPoint(at, width) : at;
  menu.style.left = `${Math.max(8, Math.min(point.x, window.innerWidth - width - 8))}px`;
  menu.style.top = `${Math.max(8, point.y + height > window.innerHeight - 8 ? point.y - height : point.y)}px`;

  function onPointer(event: Event): void {
    if (!menu.contains(event.target as Node)) close();
  }
  function onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') close();
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      buttons[(index + step + buttons.length) % buttons.length]?.focus();
    }
  }
  function close(): void {
    menu.remove();
    document.removeEventListener('pointerdown', onPointer, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('blur', close);
    document.removeEventListener('scroll', close, true);
    closeOpenMenu = null;
  }

  // Branché au tour suivant : le clic qui a ouvert le menu ne doit pas le refermer.
  setTimeout(() => {
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', close);
    document.addEventListener('scroll', close, true);
  });
  closeOpenMenu = close;
  buttons[0]?.focus();
}

// Aligné sur le bord droit du bouton, juste en dessous.
function anchorPoint(anchor: HTMLElement, width: number): { x: number; y: number } {
  const rect = anchor.getBoundingClientRect();
  return { x: rect.right - width, y: rect.bottom + 4 };
}
