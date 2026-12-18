import fs from 'node:fs';
import path from 'node:path';
import type { Theme } from '../shared/media';

export const DEFAULT_THEME = 'dark';
const ID = /^[a-z0-9][a-z0-9-]{0,49}$/;
// Valeurs acceptées : couleurs, tailles, polices… mais rien qui charge une ressource (url(), image-set()…).
const SAFE_VALUE = /^[\w\s#%(),.'"/+-]{1,200}$/;
const FORBIDDEN = /url\s*\(|image-set|image\s*\(|expression|@import|\\/i;

export interface ThemeFolder {
  dir: string;
  builtIn: boolean;
}

// "ocean-blue" -> "Ocean blue"
function nameFromId(id: string): string {
  const words = id.replace(/-+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Ne garde d'un fichier de thème que les variables CSS (--nom: valeur) et color-scheme.
export function parseTheme(css: string): { name: string | null; colorScheme: 'light' | 'dark' | null; variables: Record<string, string> } {
  const name = /\/\*\s*name:\s*([^*\n]{1,40}?)\s*\*\//i.exec(css)?.[1] ?? null;
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const variables: Record<string, string> = {};
  let colorScheme: 'light' | 'dark' | null = null;
  for (const [, property, rawValue] of code.matchAll(/(--[a-zA-Z0-9-]{1,60}|color-scheme)\s*:\s*([^;{}]*)/g)) {
    const value = rawValue.trim();
    if (property === 'color-scheme') {
      if (value === 'light' || value === 'dark') colorScheme = value;
    } else if (SAFE_VALUE.test(value) && !FORBIDDEN.test(value)) {
      variables[property] = value;
    }
  }
  return { name, colorScheme, variables };
}

// Thèmes livrés avec l'app puis ceux de l'utilisateur : un fichier .css par thème, relus à chaque demande.
export class ThemeStore {
  constructor(private readonly folders: ThemeFolder[]) {}

  list(): Theme[] {
    const themes: Theme[] = [];
    const seen = new Set<string>();
    for (const { dir, builtIn } of this.folders) {
      let files: string[];
      try {
        files = fs.readdirSync(dir).filter((file) => file.toLowerCase().endsWith('.css')).sort();
      } catch {
        continue; // pas de dossier : pas de thème
      }
      for (const file of files) {
        const id = path.basename(file, path.extname(file)).toLowerCase();
        if (seen.has(id)) continue; // un thème intégré garde la priorité
        seen.add(id);
        themes.push(this.read(path.join(dir, file), id, builtIn));
      }
    }
    return themes;
  }

  get(id: string): Theme | undefined {
    return this.list().find((theme) => theme.id === id && !theme.error);
  }

  private read(file: string, id: string, builtIn: boolean): Theme {
    const theme: Theme = { id, name: nameFromId(id), builtIn, colorScheme: 'dark', variables: {}, error: null };
    if (!ID.test(id)) return { ...theme, error: 'The file name must use lowercase letters, digits and dashes.' };
    let css: string;
    try {
      const size = fs.statSync(file).size;
      if (size > 64 * 1024) return { ...theme, error: 'The file is too big for a theme (64 KB max).' };
      css = fs.readFileSync(file, 'utf8');
    } catch (error) {
      return { ...theme, error: `The file cannot be read: ${(error as Error).message}` };
    }
    const parsed = parseTheme(css);
    if (Object.keys(parsed.variables).length === 0) {
      return { ...theme, error: 'This file has no CSS variables (lines like "--bg: #101217;").' };
    }
    return { ...theme, name: parsed.name ?? theme.name, colorScheme: parsed.colorScheme ?? 'dark', variables: parsed.variables };
  }
}
