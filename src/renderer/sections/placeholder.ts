import { el } from '../ui/dom';
import type { Section, SectionId } from './section';
import type { IconName } from '../ui/icons';

// Section vide en attendant sa vraie implémentation.
export function placeholderSection(id: SectionId, label: string, iconName: IconName, message: string): Section {
  return {
    id,
    label,
    icon: iconName,
    render(container) {
      container.append(
        el('header', { class: 'section-header' }, el('h1', {}, label)),
        el('p', { class: 'empty-state' }, message),
      );
    },
  };
}
