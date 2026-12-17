import type { IconName } from '../ui/icons';

export type SectionId = 'videos' | 'music' | 'podcasts' | 'sources' | 'settings';

// Une section de la sidebar : elle dessine son contenu dans la zone centrale.
// `render` peut renvoyer une fonction de nettoyage appelée quand on quitte la section.
export interface Section {
  id: SectionId;
  label: string;
  icon: IconName;
  render(container: HTMLElement): void | (() => void);
}
