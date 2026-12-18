import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { confirmDialog, promptDialog } from '../ui/confirm';
import { fromStream } from '../player/playable';
import { pluginItemsView, type PluginItemsView } from '../plugins/pluginItems';
import type { Section } from './section';
import { plural } from '../library/format';
import type { PluginView, ScanSummary, Source, Stream } from '../../shared/media';

function describeScan(summary: ScanSummary): string {
  return `Scan done: ${summary.added} added, ${summary.updated} updated, ${summary.removed} removed (${plural(summary.total, 'file')}).`;
}

// Section "Sources" : dossiers suivis (locaux ou partages réseau montés) et flux ouverts par leur adresse.
export const sourcesSection: Section = {
  id: 'sources',
  label: 'Sources',
  icon: 'sources',
  render(container, context) {
    const addButton = el('button', { type: 'button', class: 'button primary', id: 'add-source' }, icon('folder'), 'Add folder');
    const addPathButton = el('button', { type: 'button', class: 'button', id: 'add-network-source', title: 'Type the path of a mounted network share' }, icon('network'), 'Add network folder');
    const openStreamButton = el('button', { type: 'button', class: 'button', id: 'open-stream' }, icon('link'), 'Open a stream');
    const status = el('p', { class: 'status', role: 'status', id: 'sources-status' });
    const list = el('ul', { class: 'source-list', id: 'source-list' });
    const streamList = el('ul', { class: 'source-list', id: 'stream-list' });
    const pluginSources = el('div', { id: 'plugin-sources' });
    container.append(
      el('header', { class: 'section-header' }, el('h1', {}, 'Sources'), el('div', { class: 'toolbar' }, addPathButton, addButton)),
      status,
      el('h2', { class: 'subsection-title' }, 'Folders'),
      list,
      el('div', { class: 'subsection-header' }, el('h2', { class: 'subsection-title' }, 'Streams'), openStreamButton),
      el('p', { class: 'subsection-hint' }, 'Play a video, an HLS live stream or a web radio from its address (http:// or https://).'),
      streamList,
      pluginSources,
    );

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
        { class: `source${source.lastError ? ' has-error' : ''}`, 'data-path': source.path },
        el('span', { class: 'source-icon' }, icon(source.network ? 'network' : 'folder')),
        el(
          'div',
          { class: 'source-info' },
          el(
            'div',
            { class: 'source-path', title: source.path },
            source.path,
            source.network ? el('span', { class: 'tag' }, 'Network') : null,
            source.lastError ? el('span', { class: 'tag error' }, 'Unreachable') : null,
          ),
          el(
            'div',
            { class: 'source-meta' },
            `${plural(source.videoCount, 'video')} · ${plural(source.audioCount, 'audio file')} · last scan: ${lastScan}`,
          ),
          source.lastError ? el('div', { class: 'source-error' }, source.lastError) : null,
        ),
        el('div', { class: 'source-actions' }, rescan, remove),
      );
    }

    function streamRow(stream: Stream): HTMLLIElement {
      const play = el('button', { type: 'button', class: 'button', 'data-action': 'play' }, icon('play'), 'Play');
      const remove = el('button', { type: 'button', class: 'icon-button', 'data-action': 'remove', title: 'Remove from the list' }, icon('close'));
      play.addEventListener('click', () => void playStream(stream.url));
      remove.addEventListener('click', async () => {
        await window.epikodi.streams.remove(stream.id);
        await refresh();
      });
      return el(
        'li',
        { class: 'source stream', 'data-stream-id': stream.id },
        el('span', { class: 'source-icon' }, icon(stream.kind === 'audio' ? 'radio' : 'videos')),
        el(
          'div',
          { class: 'source-info' },
          el('div', { class: 'source-path stream-title' }, stream.title),
          el('div', { class: 'source-meta', title: stream.url }, stream.url),
        ),
        el('div', { class: 'source-actions' }, play, remove),
      );
    }

    // Vérifie le flux (le main process le contacte), puis le lit.
    function playStream(url: string): Promise<void> {
      return run('Connecting to the stream…', async () => {
        const result = await window.epikodi.streams.open(url);
        if (!result.ok) throw new Error(result.error);
        const playable = fromStream(result.value);
        void context.player.play(playable, [playable]);
        return `Playing “${result.value.title}”.`;
      });
    }

    async function refresh(): Promise<void> {
      const [sources, streams] = await Promise.all([window.epikodi.sources.list(), window.epikodi.streams.list()]);
      list.replaceChildren(...sources.map(sourceRow));
      if (sources.length === 0) {
        list.append(el('li', { class: 'empty-state' }, 'No folders yet. Click “Add folder” to scan your media.'));
      }
      streamList.replaceChildren(...streams.map(streamRow));
      if (streams.length === 0) streamList.append(el('li', { class: 'empty-row muted' }, 'No streams yet.'));
    }

    addButton.addEventListener('click', () =>
      run('Scanning…', async () => {
        const result = await window.epikodi.sources.add();
        if (!result.ok) throw new Error(result.error);
        return result.value ? describeScan(result.value.summary) : null;
      }),
    );
    addPathButton.addEventListener('click', async () => {
      const folder = await promptDialog('Path of a mounted network share (or any folder)', {
        confirmLabel: 'Add',
        placeholder: '/mnt/nas/movies or \\\\server\\share',
      });
      if (folder === null) return;
      await run('Scanning…', async () => {
        const result = await window.epikodi.sources.addPath(folder);
        if (!result.ok) throw new Error(result.error);
        return describeScan(result.value.summary);
      });
    });
    openStreamButton.addEventListener('click', async () => {
      const url = await promptDialog('Address of the stream', { confirmLabel: 'Play', placeholder: 'https://example.com/live.m3u8' });
      if (url !== null) await playStream(url);
    });

    // Sources ajoutées par les plugins : leurs éléments se chargent quand on les déplie.
    const pluginViews: PluginItemsView[] = [];
    function pluginSourceBlock(view: PluginView): HTMLElement {
      const block = el(
        'details',
        { class: 'plugin-source', 'data-view': view.key },
        el('summary', {}, icon('network'), el('span', { class: 'plugin-source-title' }, view.title), el('span', { class: 'tag' }, view.pluginName)),
      );
      let items: PluginItemsView | null = null;
      block.addEventListener('toggle', () => {
        if (!block.open || items) return;
        items = pluginItemsView(view, context.player);
        pluginViews.push(items);
        block.append(items.element);
        void items.reload();
      });
      return block;
    }
    async function refreshPluginSources(): Promise<void> {
      const views = (await window.epikodi.plugins.list()).flatMap((plugin) => plugin.sources);
      pluginViews.splice(0).forEach((view) => view.dispose());
      pluginSources.replaceChildren(
        ...(views.length
          ? [
              el('h2', { class: 'subsection-title' }, 'From plugins'),
              el('p', { class: 'subsection-hint' }, 'Sources added by your plugins. Open one to see what it offers.'),
              ...views.map(pluginSourceBlock),
            ]
          : []),
      );
    }

    const unsubscribe = window.epikodi.library.onChanged(() => {
      if (!busy) void refresh();
    });
    const unsubscribePlugins = window.epikodi.plugins.onChanged(() => void refreshPluginSources());
    void refresh();
    void refreshPluginSources();
    return () => {
      unsubscribe();
      unsubscribePlugins();
      pluginViews.forEach((view) => view.dispose());
    };
  },
};
