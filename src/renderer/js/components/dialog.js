import { el } from './dom.js';

export function confirmDialog({
  title = 'Confirm action',
  message = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  details = null
} = {}) {
  const root = document.getElementById('modal-root');
  const dialog = el('dialog', { class: 'modal', 'aria-labelledby': 'modal-title' },
    el('div', { class: 'modal-head' },
      el('h2', { class: 'modal-title', id: 'modal-title' }, title),
      message ? el('p', { class: 'modal-text' }, message) : null
    ),
    details ? el('div', { class: 'modal-body' }, details) : null,
    el('div', { class: 'modal-actions' },
      el('button', { class: 'btn', type: 'button', value: 'cancel' }, cancelLabel),
      el('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, type: 'button', value: 'confirm' }, confirmLabel)
    )
  );
  root.append(dialog);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
      dialog.close();
      dialog.remove();
    };
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish(false);
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) finish(false);
    });
    dialog.querySelector('[value="cancel"]').addEventListener('click', () => finish(false));
    dialog.querySelector('[value="confirm"]').addEventListener('click', () => finish(true));
    dialog.showModal();
    dialog.querySelector('[value="confirm"]').focus();
  });
}

export function customDialog({ title, body, actions = [], onClose = null }) {
  const root = document.getElementById('modal-root');
  const footer = el('div', { class: 'modal-actions' });
  const dialog = el('dialog', { class: 'modal' },
    el('div', { class: 'modal-head' }, el('h2', { class: 'modal-title' }, title)),
    el('div', { class: 'modal-body' }, body),
    footer
  );
  root.append(dialog);
  const close = () => {
    if (dialog.open) dialog.close();
    dialog.remove();
    if (onClose) onClose();
  };
  for (const action of actions) {
    footer.append(el('button', {
      class: `btn ${action.primary ? 'btn-primary' : ''} ${action.danger ? 'btn-danger' : ''}`.trim(),
      type: 'button',
      onclick: async () => {
        if (action.onClick) await action.onClick({ close, dialog });
        else close();
      }
    }, action.label));
  }
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  dialog.showModal();
  return { dialog, close };
}
