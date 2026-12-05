import { el } from './dom.js';
import { icon } from './icons.js';

export function toast(message, { type = 'info', title = '', duration = 5200 } = {}) {
  const region = document.getElementById('toast-region');
  if (!region) return;
  const titles = { info: 'Notice', success: 'Done', error: 'Something went wrong', warning: 'Heads up' };
  const node = el('div', { class: `toast ${type}`, role: type === 'error' ? 'alert' : 'status' },
    icon(type === 'success' ? 'check' : type === 'error' ? 'alert' : type === 'warning' ? 'alert' : 'info', 17),
    el('div', { class: 'toast-body' },
      el('div', { class: 'toast-title' }, title || titles[type] || 'Notice'),
      el('div', { class: 'toast-message' }, message)
    ),
    el('button', { class: 'toast-close', type: 'button', 'aria-label': 'Dismiss notification', onclick: () => node.remove() }, '\u00d7')
  );
  region.append(node);
  if (duration > 0) setTimeout(() => node.remove(), duration);
  return node;
}

export function toastError(error, title = '') {
  return toast(error && error.message ? error.message : String(error), { type: 'error', title });
}
