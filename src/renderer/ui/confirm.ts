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

// Demande un texte (nom de playlist…). Renvoie le texte saisi, ou null si l'utilisateur annule.
export function promptDialog(message: string, options: { value?: string; confirmLabel: string; placeholder?: string }): Promise<string | null> {
  return new Promise((resolve) => {
    const input = el('input', { type: 'text', class: 'text-input', value: options.value ?? '', placeholder: options.placeholder ?? '', maxlength: 100 });
    const cancel = el('button', { type: 'button', class: 'button', 'data-choice': 'cancel' }, 'Cancel');
    const confirm = el('button', { type: 'submit', class: 'button primary', 'data-choice': 'ok' }, options.confirmLabel);
    const form = el('form', { method: 'dialog' }, el('label', { class: 'dialog-label' }, message, input), el('div', { class: 'dialog-buttons' }, cancel, confirm));
    const dialog = el('dialog', { class: 'dialog' }, form);
    const close = (answer: string | null) => {
      dialog.close();
      dialog.remove();
      resolve(answer);
    };
    const update = () => (confirm.disabled = input.value.trim() === '');
    input.addEventListener('input', update);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (input.value.trim() !== '') close(input.value);
    });
    cancel.addEventListener('click', () => close(null));
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      close(null);
    });
    update();
    document.body.append(dialog);
    dialog.showModal();
    input.select();
  });
}
