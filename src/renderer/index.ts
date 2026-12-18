import './styles.css';
import { byId } from './ui/dom';
import { hydrateIcons } from './ui/icons';
import { createNavigation } from './ui/navigation';
import { createPlayer } from './player/player';
import { createQueuePanel } from './player/queuePanel';
import { sections } from './sections';

// Point d'entrée de la page : construit la mise en page et affiche la première section.
async function init(): Promise<void> {
  hydrateIcons();
  const player = createPlayer();
  createQueuePanel(player);
  const navigation = createNavigation(byId('nav'), byId('content'), sections, player);
  navigation.show('videos');

  const version = await window.epikodi.getVersion();
  document.title = `EpiKodi ${version}`;
}

void init();
