import { el } from './dom';

// Fenêtre de confirmation modale. Renvoie true si l'utilisateur confirme.
export function confirmDialog(message: string, confirmLabel: string): Promise<boolean> {
  return new Promise((resolve) => {
    const cancel = el('button', { type: 'button', class: 'button' }, 'Cancel');
    const confirm = el('button', { type: 'button', class: 'button danger', 'data-confirm': true }, confirmLabel);
    const dialog = el(
      'dialog',
      { class: 'dialog' },
      el('p', {}, message),
      el('div', { class: 'dialog-buttons' }, cancel, confirm),
    );
    const close = (answer: boolean) => {
      dialog.close();
      dialog.remove();
      resolve(answer);
    };
    cancel.addEventListener('click', () => close(false));
    confirm.addEventListener('click', () => close(true));
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      close(false);
    });
    document.body.append(dialog);
    dialog.showModal();
    cancel.focus();
  });
}
