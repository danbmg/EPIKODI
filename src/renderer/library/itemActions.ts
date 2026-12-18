import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { openMenu, type MenuItem } from '../ui/menu';
import { promptDialog } from '../ui/confirm';
import { toast } from '../ui/toast';
import { plural } from './format';
import { fromMedia } from '../player/playable';
import type { Player } from '../player/player';
import type { MediaItem } from '../../shared/media';

const describe = (items: MediaItem[]) => (items.length === 1 ? `“${items[0].title}”` : plural(items.length, 'item'));

// Crée une playlist en demandant son nom. Renvoie son id, ou null si annulé / refusé.
export async function createPlaylist(): Promise<number | null> {
  const name = await promptDialog('Name of the new playlist', { confirmLabel: 'Create', placeholder: 'My playlist' });
  if (name === null) return null;
  const result = await window.epikodi.playlists.create(name);
  if (!result.ok) {
    toast(result.error, true);
    return null;
  }
  return result.value.id;
}

// Fenêtre "Ajouter à une playlist" : choix d'une playlist existante ou création. Renvoie l'id choisi.
function pickPlaylist(): Promise<number | null> {
  return new Promise((resolve) => {
    const list = el('div', { class: 'playlist-choices' });
    const createButton = el('button', { type: 'button', class: 'button', id: 'picker-new-playlist' }, icon('plus'), 'New playlist');
    const cancel = el('button', { type: 'button', class: 'button' }, 'Cancel');
    const dialog = el(
      'dialog',
      { class: 'dialog playlist-picker' },
      el('h2', { class: 'dialog-title' }, 'Add to playlist'),
      list,
      el('div', { class: 'dialog-buttons spread' }, createButton, cancel),
    );
    const close = (answer: number | null) => {
      dialog.close();
      dialog.remove();
      resolve(answer);
    };
    cancel.addEventListener('click', () => close(null));
    createButton.addEventListener('click', async () => {
      dialog.close();
      const id = await createPlaylist();
      dialog.remove();
      resolve(id);
    });
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      close(null);
    });
    void window.epikodi.playlists.list().then((playlists) => {
      list.replaceChildren(
        ...playlists.map((playlist) => {
          const button = el(
            'button',
            { type: 'button', class: 'playlist-choice', 'data-playlist-id': playlist.id },
            icon('playlist'),
            el('span', { class: 'playlist-choice-name' }, playlist.name),
            el('span', { class: 'muted' }, plural(playlist.itemCount, 'item')),
          );
          button.addEventListener('click', () => close(playlist.id));
          return button;
        }),
      );
      if (playlists.length === 0) list.append(el('p', { class: 'muted' }, 'No playlists yet.'));
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

export async function addToPlaylist(items: MediaItem[]): Promise<void> {
  const id = await pickPlaylist();
  if (id === null) return;
  const result = await window.epikodi.playlists.add(
    id,
    items.map((item) => item.id),
  );
  if (!result.ok) return toast(result.error, true);
  const playlist = (await window.epikodi.playlists.list()).find((p) => p.id === id);
  toast(`Added ${describe(items)} to “${playlist?.name ?? 'playlist'}”.`);
}

// Actions proposées sur un ou plusieurs médias de la bibliothèque.
export function mediaActions(items: MediaItem[], player: Player): MenuItem[] {
  return [
    {
      label: 'Play next',
      icon: 'playNext',
      action: () => {
        player.enqueue(items.map(fromMedia), 'next');
        toast(`${describe(items)} will play next.`);
      },
    },
    {
      label: 'Add to queue',
      icon: 'queue',
      action: () => {
        player.enqueue(items.map(fromMedia), 'end');
        toast(`Added ${describe(items)} to the queue.`);
      },
    },
    { label: 'Add to playlist…', icon: 'playlist', action: () => void addToPlaylist(items) },
  ];
}

// Bouton "…" qui ouvre le menu des actions, et clic droit sur `target`.
export function attachMediaMenu(target: HTMLElement, items: () => MediaItem[], player: Player): HTMLButtonElement {
  const button = el('button', { type: 'button', class: 'icon-button more-button', title: 'More actions', 'aria-haspopup': 'menu' }, icon('more'));
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    openMenu(mediaActions(items(), player), button);
  });
  target.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    openMenu(mediaActions(items(), player), { x: event.clientX, y: event.clientY });
  });
  return button;
}
