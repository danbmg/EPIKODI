import './styles.css';
import { byId } from './ui/dom';
import { hydrateIcons } from './ui/icons';
import { createNavigation } from './ui/navigation';
import { applySavedTheme } from './ui/theme';
import { createPlayer } from './player/player';
import { createQueuePanel } from './player/queuePanel';
import { pluginSection } from './plugins/pluginSection';
import { sections } from './sections';
import type { Section } from './sections/section';
import type { PluginInfo } from '../shared/media';

// Sections des plugins actifs, placées avant Sources et Settings.
function withPlugins(plugins: PluginInfo[]): Section[] {
  const added = plugins.flatMap((plugin) => plugin.sections.map(pluginSection));
  const at = sections.findIndex((section) => section.id === 'sources');
  return [...sections.slice(0, at), ...added, ...sections.slice(at)];
}

// Point d'entrée de la page : construit la mise en page et affiche la première section.
async function init(): Promise<void> {
  hydrateIcons();
  await applySavedTheme();
  const player = createPlayer();
  createQueuePanel(player);
  const navigation = createNavigation(byId('nav'), byId('content'), withPlugins(await window.epikodi.plugins.list()), player);
  navigation.show('videos');
  window.epikodi.plugins.onChanged(async () => navigation.setSections(withPlugins(await window.epikodi.plugins.list())));

  const version = await window.epikodi.getVersion();
  document.title = `EpiKodi ${version}`;
}

void init();
