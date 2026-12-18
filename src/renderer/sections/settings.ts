import { el } from '../ui/dom';
import type { Section } from './section';

// Carte de réglages : titre, explication, contenu.
export function settingsCard(id: string, title: string, description: string, ...content: (Node | null)[]): HTMLElement {
  return el('section', { class: 'settings-card', id }, el('h2', {}, title), el('p', { class: 'settings-description' }, description), ...content);
}

function tmdbCard(): HTMLElement {
  const input = el('input', {
    type: 'password',
    class: 'text-input',
    id: 'tmdb-key',
    placeholder: 'API key or API Read Access Token',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': 'TheMovieDB API key',
  });
  const show = el('button', { type: 'button', class: 'button', title: 'Show or hide the key' }, 'Show');
  const save = el('button', { type: 'button', class: 'button primary', id: 'tmdb-save' }, 'Save');
  const status = el('p', { class: 'status', role: 'status', id: 'tmdb-status' });

  show.addEventListener('click', () => {
    input.type = input.type === 'password' ? 'text' : 'password';
    show.textContent = input.type === 'password' ? 'Show' : 'Hide';
  });
  save.addEventListener('click', async () => {
    const result = await window.epikodi.settings.update({ tmdbApiKey: input.value });
    status.classList.toggle('error', !result.ok);
    status.textContent = result.ok ? (result.value.tmdbApiKey ? 'API key saved.' : 'API key removed.') : result.error;
  });
  void window.epikodi.settings.get().then((settings) => (input.value = settings.tmdbApiKey));

  return settingsCard(
    'settings-tmdb',
    'TheMovieDB',
    'Show the poster, synopsis, year and rating of your movies. Create a free account on themoviedb.org, then copy your API key (or API Read Access Token) from your account settings, in the API page. The key stays on this computer.',
    el('div', { class: 'settings-row' }, input, show, save),
    status,
  );
}

function aboutCard(): HTMLElement {
  const version = el('span', { id: 'app-version' });
  void window.epikodi.getVersion().then((value) => (version.textContent = value));
  return settingsCard('settings-about', 'About', 'EpiKodi — a media center for your videos, music and podcasts.', el('p', { class: 'muted' }, 'Version ', version));
}

// Cartes affichées dans Settings, dans l'ordre.
export const settingsCards: (() => HTMLElement)[] = [tmdbCard, aboutCard];

export const settingsSection: Section = {
  id: 'settings',
  label: 'Settings',
  icon: 'settings',
  render(container) {
    container.append(
      el('header', { class: 'section-header' }, el('h1', {}, 'Settings')),
      el('div', { class: 'settings-list' }, ...settingsCards.map((card) => card())),
    );
  },
};
