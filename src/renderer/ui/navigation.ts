import { el } from './dom';
import { icon } from './icons';
import type { Player } from '../player/player';
import type { Section, SectionId } from '../sections/section';

export interface Navigation {
  show(id: SectionId): void;
  current(): SectionId;
}

// Construit la sidebar et affiche la section choisie dans la zone centrale.
export function createNavigation(nav: HTMLElement, content: HTMLElement, sections: Section[], player: Player): Navigation {
  const buttons = new Map<SectionId, HTMLButtonElement>();
  let currentId = sections[0].id;
  let cleanup: (() => void) | void;

  for (const section of sections) {
    const button = el(
      'button',
      { class: 'nav-item', type: 'button', title: section.label, 'data-section': section.id },
      icon(section.icon),
      el('span', { class: 'nav-label' }, section.label),
    );
    button.addEventListener('click', () => show(section.id));
    buttons.set(section.id, button);
    nav.append(button);
  }

  function show(id: SectionId): void {
    const section = sections.find((s) => s.id === id);
    if (!section) return;
    cleanup?.();
    currentId = id;
    for (const [sectionId, button] of buttons) {
      if (sectionId === id) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    content.replaceChildren();
    content.dataset.section = id;
    content.scrollTop = 0;
    cleanup = section.render(content, { navigate: show, player });
  }

  return { show, current: () => currentId };
}
