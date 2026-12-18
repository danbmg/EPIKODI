import { el, replace } from '../ui/dom';
import { icon } from '../ui/icons';
import { applyTheme } from '../ui/theme';
import type { PluginInfo, Theme } from '../../shared/media';
import type { Section } from './section';

// Carte de réglages : titre, explication, contenu.
export function settingsCard(id: string, title: string, description: string, ...content: (Node | null)[]): HTMLElement {
  return el('section', { class: 'settings-card', id }, el('h2', {}, title), el('p', { class: 'settings-description' }, description), ...content);
}

// Aperçu miniature d'un thème, dessiné avec ses propres variables.
function themePreview(theme: Theme): HTMLElement {
  const preview = el(
    'div',
    { class: 'theme-preview', 'aria-hidden': 'true' },
    el('div', { class: 'theme-preview-sidebar' }, el('span', { class: 'theme-preview-dot' })),
    el(
      'div',
      { class: 'theme-preview-main' },
      el('span', { class: 'theme-preview-line' }),
      el('span', { class: 'theme-preview-line short' }),
      el('span', { class: 'theme-preview-card' }, el('span', { class: 'theme-preview-button' })),
    ),
  );
  for (const [name, value] of Object.entries(theme.variables)) preview.style.setProperty(name, value);
  return preview;
}

function appearanceCard(): HTMLElement {
  const list = el('div', { class: 'theme-list', id: 'theme-list', role: 'radiogroup', 'aria-label': 'Theme' });
  const status = el('p', { class: 'status', role: 'status', id: 'theme-status' });
  const openFolder = el('button', { type: 'button', class: 'button', id: 'open-themes-folder' }, icon('folder'), 'Open themes folder');
  openFolder.addEventListener('click', () => void window.epikodi.themes.openFolder());

  async function refresh(): Promise<void> {
    const [themes, settings] = await Promise.all([window.epikodi.themes.list(), window.epikodi.settings.get()]);
    const options = themes.map((theme) => {
      const selected = theme.id === settings.theme;
      const option = el(
        'button',
        {
          type: 'button',
          class: 'theme-option',
          role: 'radio',
          'aria-checked': String(selected),
          'data-theme-id': theme.id,
          title: theme.error ?? theme.name,
        },
        themePreview(theme),
        el('span', { class: 'theme-name' }, theme.name, theme.builtIn ? null : el('span', { class: 'tag' }, 'Custom')),
        theme.error ? el('span', { class: 'theme-error' }, theme.error) : null,
      );
      option.disabled = theme.error !== null;
      option.addEventListener('click', async () => {
        const result = await window.epikodi.settings.update({ theme: theme.id });
        status.classList.toggle('error', !result.ok);
        status.textContent = result.ok ? '' : result.error;
        if (!result.ok) return;
        applyTheme(theme);
        for (const other of list.querySelectorAll('.theme-option')) other.setAttribute('aria-checked', String(other === option));
      });
      return option;
    });
    replace(list, ...options);
  }
  void refresh();

  return settingsCard(
    'settings-appearance',
    'Appearance',
    'Choose the colors of EpiKodi. A theme is a CSS file of color variables: copy one of the built-in themes into the themes folder, change its colors, then come back here to pick it.',
    list,
    status,
    el('div', { class: 'settings-row' }, openFolder),
  );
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

const STATUS_LABELS: Partial<Record<PluginInfo['status'], string>> = {
  starting: 'Starting…',
  crashed: 'Crashed',
  invalid: 'Invalid',
};

function pluginRow(plugin: PluginInfo): HTMLElement {
  const toggle = el('input', {
    type: 'checkbox',
    class: 'switch',
    'data-plugin-toggle': plugin.id,
    'aria-label': `Turn the ${plugin.name} plugin on or off`,
  });
  toggle.checked = plugin.status === 'active' || plugin.status === 'starting';
  toggle.disabled = plugin.status === 'invalid' || plugin.status === 'starting';
  toggle.addEventListener('change', async () => {
    toggle.disabled = true;
    const result = await window.epikodi.plugins.setEnabled(plugin.id, toggle.checked);
    if (!result.ok) {
      toggle.checked = !toggle.checked;
      toggle.disabled = false;
    }
  });
  const statusLabel = STATUS_LABELS[plugin.status];
  const adds = [...plugin.sections.map((view) => `the “${view.title}” section`), ...plugin.sources.map((view) => `the “${view.title}” source`)];
  return el(
    'li',
    { class: `plugin is-${plugin.status}`, 'data-plugin-id': plugin.id },
    el(
      'div',
      { class: 'plugin-info' },
      el(
        'div',
        { class: 'plugin-name' },
        plugin.name,
        plugin.version ? el('span', { class: 'muted plugin-version' }, ` ${plugin.version}`) : null,
        plugin.builtIn ? el('span', { class: 'tag' }, 'Built-in') : null,
        statusLabel ? el('span', { class: `tag${plugin.status === 'starting' ? '' : ' error'}`, 'data-status': plugin.status }, statusLabel) : null,
      ),
      plugin.description ? el('p', { class: 'plugin-description' }, plugin.description) : null,
      adds.length ? el('p', { class: 'plugin-adds muted' }, `Adds ${adds.join(' and ')}.`) : null,
      plugin.error ? el('p', { class: 'plugin-error' }, plugin.error) : null,
    ),
    el('label', { class: 'switch-label' }, toggle),
  );
}

function pluginsCard(onLeave: (cleanup: () => void) => void): HTMLElement {
  const list = el('ul', { class: 'plugin-list', id: 'plugin-list' });
  const openFolder = el('button', { type: 'button', class: 'button', id: 'open-plugins-folder' }, icon('folder'), 'Open plugins folder');
  openFolder.addEventListener('click', () => void window.epikodi.plugins.openFolder());

  async function refresh(): Promise<void> {
    const plugins = await window.epikodi.plugins.list();
    replace(list, ...(plugins.length ? plugins.map(pluginRow) : [el('li', { class: 'muted' }, 'No plugins installed.')]));
  }
  onLeave(window.epikodi.plugins.onChanged(() => void refresh()));
  void refresh();

  return settingsCard(
    'settings-plugins',
    'Plugins',
    'Plugins add sections and sources to EpiKodi. Put a plugin folder in the plugins folder, then restart the app. A plugin that crashes is turned off. Only install plugins you trust: they run with the same rights as the app.',
    list,
    el('div', { class: 'settings-row' }, openFolder),
  );
}

function aboutCard(): HTMLElement {
  const version = el('span', { id: 'app-version' });
  void window.epikodi.getVersion().then((value) => (version.textContent = value));
  return settingsCard('settings-about', 'About', 'EpiKodi — a media center for your videos, music and podcasts.', el('p', { class: 'muted' }, 'Version ', version));
}

// Cartes affichées dans Settings, dans l'ordre. `onLeave` enregistre un nettoyage à faire en quittant la page.
export const settingsCards: ((onLeave: (cleanup: () => void) => void) => HTMLElement)[] = [appearanceCard, tmdbCard, pluginsCard, aboutCard];

export const settingsSection: Section = {
  id: 'settings',
  label: 'Settings',
  icon: 'settings',
  render(container) {
    const cleanups: (() => void)[] = [];
    container.append(
      el('header', { class: 'section-header' }, el('h1', {}, 'Settings')),
      el('div', { class: 'settings-list' }, ...settingsCards.map((card) => card((cleanup) => cleanups.push(cleanup)))),
    );
    return () => cleanups.forEach((cleanup) => cleanup());
  },
};
