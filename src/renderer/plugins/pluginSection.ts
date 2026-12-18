import { el } from '../ui/dom';
import { icon, isIconName } from '../ui/icons';
import { pluginItemsView } from './pluginItems';
import type { Section } from '../sections/section';
import type { PluginView } from '../../shared/media';

// Section de la sidebar ajoutée par un plugin.
export function pluginSection(view: PluginView): Section {
  return {
    id: `plugin:${view.key}`,
    label: view.title,
    icon: isIconName(view.icon) ? view.icon : 'plugin',
    render(container, context) {
      const items = pluginItemsView(view, context.player);
      const refresh = el('button', { type: 'button', class: 'button', id: 'plugin-refresh' }, icon('refresh'), 'Refresh');
      refresh.addEventListener('click', () => void items.reload());
      container.append(
        el(
          'header',
          { class: 'section-header' },
          el('div', { class: 'section-title' }, el('h1', {}, view.title), el('span', { class: 'section-count' }, `From the ${view.pluginName} plugin`)),
          refresh,
        ),
        items.element,
      );
      void items.reload();
      return () => items.dispose();
    },
  };
}
