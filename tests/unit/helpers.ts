import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Crée un dossier temporaire avec les fichiers donnés (chemins relatifs → contenu).
export function makeTree(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'epikodi-test-'));
  for (const [relative, content] of Object.entries(files)) writeFile(root, relative, content);
  return root;
}

export function writeFile(root: string, relative: string, content = 'x'): string {
  const full = path.join(root, relative);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}

export function removeTree(root: string): void {
  fs.rmSync(root, { recursive: true, force: true });
}
