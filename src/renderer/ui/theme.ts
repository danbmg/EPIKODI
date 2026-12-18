import type { Theme } from '../../shared/media';

// Variables posées par le thème précédent, retirées au changement de thème.
let applied: string[] = [];

// Applique un thème à toute la page, sans recharger.
export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  for (const name of applied) root.style.removeProperty(name);
  applied = Object.keys(theme.variables);
  for (const [name, value] of Object.entries(theme.variables)) root.style.setProperty(name, value);
  root.style.colorScheme = theme.colorScheme;
  root.dataset.theme = theme.id;
}

// Applique le thème enregistré (ou le thème sombre si le fichier a disparu).
export async function applySavedTheme(): Promise<void> {
  const [settings, themes] = await Promise.all([window.epikodi.settings.get(), window.epikodi.themes.list()]);
  const usable = themes.filter((theme) => !theme.error);
  const theme = usable.find((candidate) => candidate.id === settings.theme) ?? usable.find((candidate) => candidate.id === 'dark');
  if (theme) applyTheme(theme);
}
