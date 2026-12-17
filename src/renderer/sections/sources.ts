import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { confirmDialog } from '../ui/confirm';
import type { Section } from './section';
import type { ScanSummary, Source } from '../../shared/media';

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function describeScan(summary: ScanSummary): string {
  return `Scan done: ${summary.added} added, ${summary.updated} updated, ${summary.removed} removed (${plural(summary.total, 'file')}).`;
}

// Section "Sources" : ajouter, rescanner et retirer les dossiers suivis.
export const sourcesSection: Section = {
  id: 'sources',
  label: 'Sources',
  icon: 'sources',
  render(container) {
    const addButton = el('button', { type: 'button', class: 'button primary', id: 'add-source' }, icon('folder'), 'Add folder');
    const status = el('p', { class: 'status', role: 'status', id: 'sources-status' });
    const list = el('ul', { class: 'source-list', id: 'source-list' });
    container.append(el('header', { class: 'section-header' }, el('h1', {}, 'Sources'), addButton), status, list);

    let busy = false;

    function setStatus(message: string, isError = false): void {
      status.textContent = message;
      status.classList.toggle('error', isError);
    }

    // Exécute une action longue en bloquant les boutons, puis affiche son résultat.
    async function run(pending: string, action: () => Promise<string | null>): Promise<void> {
      if (busy) return;
      busy = true;
      container.classList.add('busy');
      setStatus(pending);
      try {
        const message = await action();
        setStatus(message ?? '');
      } catch (error) {
        setStatus(error instanceof Error ? error.message : String(error), true);
      } finally {
        busy = false;
        container.classList.remove('busy');
        await refresh();
      }
    }

    function sourceRow(source: Source): HTMLLIElement {
      const rescan = el('button', { type: 'button', class: 'button', 'data-action': 'rescan' }, icon('refresh'), 'Rescan');
      const remove = el('button', { type: 'button', class: 'button', 'data-action': 'remove' }, icon('trash'), 'Remove');
      const lastScan = source.lastScanAt ? new Date(source.lastScanAt).toLocaleString() : 'never';

      rescan.addEventListener('click', () =>
        run(`Scanning ${source.path}…`, async () => {
          const result = await window.epikodi.sources.rescan(source.id);
          if (!result.ok) throw new Error(result.error);
          return describeScan(result.value);
        }),
      );
      remove.addEventListener('click', async () => {
        const confirmed = await confirmDialog(
          `Remove “${source.path}” from the library? Files on disk are not deleted.`,
          'Remove',
        );
        if (!confirmed) return;
        await run('Removing…', async () => {
          const result = await window.epikodi.sources.remove(source.id);
          if (!result.ok) throw new Error(result.error);
          return 'Source removed.';
        });
      });

      return el(
        'li',
        { class: 'source', 'data-path': source.path },
        el('span', { class: 'source-icon' }, icon('folder')),
        el(
          'div',
          { class: 'source-info' },
          el('div', { class: 'source-path', title: source.path }, source.path),
          el(
            'div',
            { class: 'source-meta' },
            `${plural(source.videoCount, 'video')} · ${plural(source.audioCount, 'audio file')} · last scan: ${lastScan}`,
          ),
        ),
        el('div', { class: 'source-actions' }, rescan, remove),
      );
    }

    async function refresh(): Promise<void> {
      const sources = await window.epikodi.sources.list();
      list.replaceChildren(...sources.map(sourceRow));
      if (sources.length === 0) {
        list.append(el('li', { class: 'empty-state' }, 'No folders yet. Click “Add folder” to scan your media.'));
      }
    }

    addButton.addEventListener('click', () =>
      run('Scanning…', async () => {
        const result = await window.epikodi.sources.add();
        if (!result.ok) throw new Error(result.error);
        return result.value ? describeScan(result.value.summary) : null;
      }),
    );

    const unsubscribe = window.epikodi.library.onChanged(() => {
      if (!busy) void refresh();
    });
    void refresh();
    return unsubscribe;
  },
};
