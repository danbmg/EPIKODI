import { el } from './dom';
import { icon } from './icons';
import type { Player } from '../player/player';
import type { Section, SectionId } from '../sections/section';

export interface Navigation {
  show(id: SectionId): void;
  current(): SectionId;
  // Remplace la liste des sections (plugins activés ou désactivés) sans recharger la section affichée.
  setSections(sections: Section[]): void;
}

// Construit la sidebar et affiche la section choisie dans la zone centrale.
export function createNavigation(nav: HTMLElement, content: HTMLElement, initial: Section[], player: Player): Navigation {
  let sections = initial;
  const buttons = new Map<SectionId, HTMLButtonElement>();
  let currentId = sections[0].id;
  let cleanup: (() => void) | void;

  function renderButtons(): void {
    buttons.clear();
    nav.replaceChildren(
      ...sections.map((section) => {
        const button = el(
          'button',
          { class: 'nav-item', type: 'button', title: section.label, 'data-section': section.id },
          icon(section.icon),
          el('span', { class: 'nav-label' }, section.label),
        );
        if (section.id === currentId) button.setAttribute('aria-current', 'page');
        button.addEventListener('click', () => show(section.id));
        buttons.set(section.id, button);
        return button;
      }),
    );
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

  function setSections(next: Section[]): void {
    sections = next;
    renderButtons();
    // La section affichée a disparu (plugin désactivé) : retour à la première.
    if (!sections.some((section) => section.id === currentId)) show(sections[0].id);
  }

  renderButtons();
  return { show, current: () => currentId, setSections };
}
