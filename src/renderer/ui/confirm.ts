import { el } from './dom';

export interface Choice<T> {
  label: string;
  value: T;
  style?: 'primary' | 'danger';
}

// Fenêtre modale avec plusieurs boutons. Renvoie la valeur choisie, ou null si l'utilisateur annule (Échap).
export function askChoice<T>(message: string, choices: Choice<T>[]): Promise<T | null> {
  return new Promise((resolve) => {
    const dialog = el('dialog', { class: 'dialog' }, el('p', {}, message));
    const close = (answer: T | null) => {
      dialog.close();
      dialog.remove();
      resolve(answer);
    };
    const buttons = choices.map((choice) => {
      const button = el('button', { type: 'button', class: `button ${choice.style ?? ''}`, 'data-choice': String(choice.value) }, choice.label);
      button.addEventListener('click', () => close(choice.value));
      return button;
    });
    dialog.append(el('div', { class: 'dialog-buttons' }, ...buttons));
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      close(null);
    });
    document.body.append(dialog);
    dialog.showModal();
    (buttons.find((_, i) => choices[i].style === 'primary') ?? buttons[0])?.focus();
  });
}

// Confirmation simple : Annuler / action. Renvoie true si l'utilisateur confirme.
export async function confirmDialog(message: string, confirmLabel: string): Promise<boolean> {
  const answer = await askChoice(message, [
    { label: 'Cancel', value: false },
    { label: confirmLabel, value: true, style: 'danger' },
  ]);
  return answer === true;
}
