import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseTheme, ThemeStore } from '../../src/main/themes';

describe('parseTheme', () => {
  it('keeps the CSS variables, color-scheme and the name comment', () => {
    const css = `/* name: Ocean Blue */
      /* --commented: red; */
      :root {
        color-scheme: light;
        --bg: #001f3f;
        --accent:rgb(57 204 204 / 90%);
        --font: 'Inter', sans-serif;
      }`;
    expect(parseTheme(css)).toEqual({
      name: 'Ocean Blue',
      colorScheme: 'light',
      variables: { '--bg': '#001f3f', '--accent': 'rgb(57 204 204 / 90%)', '--font': "'Inter', sans-serif" },
    });
  });

  it('drops anything that is not a safe variable', () => {
    const css = `
      @import url("https://evil.example/x.css");
      :root {
        color-scheme: purple;
        background: url(https://evil.example/track.png);
        --image: url(https://evil.example/track.png);
        --set: image-set("a.png" 1x);
        --escape: \\75 rl(x);
        --html: <script>;
        --ok: 12px;
      }
      body { color: red; }`;
    expect(parseTheme(css)).toEqual({ name: null, colorScheme: null, variables: { '--ok': '12px' } });
  });
});

describe('ThemeStore', () => {
  let builtIn: string;
  let user: string;

  beforeEach(() => {
    builtIn = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-themes-'));
    user = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-user-themes-'));
    fs.writeFileSync(path.join(builtIn, 'dark.css'), '/* name: Dark */ :root { color-scheme: dark; --bg: #000; }');
    fs.writeFileSync(path.join(builtIn, 'light.css'), ':root { color-scheme: light; --bg: #fff; }');
  });

  afterEach(() => {
    fs.rmSync(builtIn, { recursive: true, force: true });
    fs.rmSync(user, { recursive: true, force: true });
  });

  it('lists the built-in themes, then the user themes', () => {
    fs.writeFileSync(path.join(user, 'ocean-blue.css'), ':root { --bg: #001f3f; }');
    fs.writeFileSync(path.join(user, 'dark.css'), ':root { --bg: red; }'); // ne remplace pas le thème intégré
    fs.writeFileSync(path.join(user, 'notes.txt'), 'not a theme');
    const store = new ThemeStore([
      { dir: builtIn, builtIn: true },
      { dir: user, builtIn: false },
      { dir: path.join(user, 'missing'), builtIn: false },
    ]);
    expect(store.list()).toEqual([
      { id: 'dark', name: 'Dark', builtIn: true, colorScheme: 'dark', variables: { '--bg': '#000' }, error: null },
      { id: 'light', name: 'Light', builtIn: true, colorScheme: 'light', variables: { '--bg': '#fff' }, error: null },
      { id: 'ocean-blue', name: 'Ocean blue', builtIn: false, colorScheme: 'dark', variables: { '--bg': '#001f3f' }, error: null },
    ]);
    expect(store.get('light')?.variables).toEqual({ '--bg': '#fff' });
  });

  it('shows why a theme file cannot be used', () => {
    fs.writeFileSync(path.join(user, 'empty.css'), 'body { color: red; }');
    fs.writeFileSync(path.join(user, 'My Theme.css'), ':root { --bg: #fff; }');
    fs.writeFileSync(path.join(user, 'huge.css'), `:root { --bg: #fff; }${' '.repeat(70 * 1024)}`);
    const store = new ThemeStore([{ dir: user, builtIn: false }]);
    const errors = Object.fromEntries(store.list().map((theme) => [theme.id, theme.error]));
    expect(errors).toEqual({
      empty: 'This file has no CSS variables (lines like "--bg: #101217;").',
      huge: 'The file is too big for a theme (64 KB max).',
      'my theme': 'The file name must use lowercase letters, digits and dashes.',
    });
    expect(store.get('empty')).toBeUndefined();
  });

  it('ships a dark and a light theme', () => {
    const store = new ThemeStore([{ dir: path.resolve(__dirname, '../../themes'), builtIn: true }]);
    const themes = store.list();
    expect(themes.map((theme) => [theme.id, theme.name, theme.colorScheme, theme.error])).toEqual([
      ['dark', 'Dark', 'dark', null],
      ['light', 'Light', 'light', null],
    ]);
    // Les deux thèmes définissent les mêmes variables.
    expect(Object.keys(themes[1].variables).sort()).toEqual(Object.keys(themes[0].variables).sort());
  });
});
