import type { IconName } from '../ui/icons';
import type { Player } from '../player/player';

export type BuiltInSectionId = 'videos' | 'music' | 'playlists' | 'podcasts' | 'sources' | 'settings';
// Les sections ajoutées par un plugin : "plugin:<plugin>/<id>".
export type SectionId = BuiltInSectionId | `plugin:${string}`;

// Ce que l'application met à disposition des sections.
export interface SectionContext {
  navigate(id: SectionId): void;
  player: Player;
}

// Une section de la sidebar : elle dessine son contenu dans la zone centrale.
// `render` peut renvoyer une fonction de nettoyage appelée quand on quitte la section.
export interface Section {
  id: SectionId;
  label: string;
  icon: IconName;
  render(container: HTMLElement, context: SectionContext): void | (() => void);
}
