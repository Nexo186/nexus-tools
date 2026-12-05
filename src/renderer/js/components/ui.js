import { el } from './dom.js';
import { icon } from './icons.js';
import { state } from '../state.js';
import { toastError } from './toast.js';

export function toolHeader(meta, { actions = [] } = {}) {
  const favorite = state.isFavorite(meta.id);
  const favButton = el('button', {
    class: `icon-button ${favorite ? 'is-active' : ''}`,
    type: 'button',
    'aria-label': favorite ? 'Remove from favorites' : 'Add to favorites',
    'aria-pressed': String(favorite),
    title: favorite ? 'Remove from favorites' : 'Add to favorites'
  }, icon('star', 17));
  if (favorite) favButton.style.color = 'var(--warning)';
  favButton.addEventListener('click', async () => {
    try {
      const nowFavorite = await state.toggleFavorite(meta.id);
      favButton.classList.toggle('is-active', nowFavorite);
      favButton.setAttribute('aria-pressed', String(nowFavorite));
      favButton.setAttribute('aria-label', nowFavorite ? 'Remove from favorites' : 'Add to favorites');
      favButton.title = nowFavorite ? 'Remove from favorites' : 'Add to favorites';
      favButton.style.color = nowFavorite ? 'var(--warning)' : '';
    } catch (error) {
      toastError(error, 'Could not update favorites');
    }
  });

  return el('header', { class: 'tool-header' },
    el('div', { class: 'tool-header-icon' }, icon(meta.icon, 26)),
    el('div', { class: 'tool-header-copy' },
      el('div', { class: 'tool-header-title' },
        meta.title,
        el('a', { class: 'badge badge-neutral', href: `#/category/${meta.categoryId}` }, meta.category)
      ),
      el('p', { class: 'tool-header-description' }, meta.description)
    ),
    el('div', { class: 'tool-header-actions' }, ...actions, favButton)
  );
}

export function pageHeader({ eyebrow, title, description, actions = [] }) {
  return el('header', { class: 'page-header' },
    el('div', { class: 'page-header-copy' },
      eyebrow ? el('div', { class: 'eyebrow' }, eyebrow) : null,
      el('h1', { class: 'page-title' }, title),
      description ? el('p', { class: 'page-description' }, description) : null
    ),
    actions.length ? el('div', { class: 'page-header-actions' }, ...actions) : null
  );
}

export function card({ title, subtitle, body, footer, actions = [], className = '' }) {
  return el('section', { class: `card ${className}`.trim() },
    title ? el('div', { class: 'card-header' },
      el('div', {},
        el('h2', { class: 'card-title' }, title),
        subtitle ? el('p', { class: 'card-subtitle' }, subtitle) : null
      ),
      actions.length ? el('div', { class: 'card-actions' }, ...actions) : null
    ) : null,
    el('div', { class: 'card-body' }, body),
    footer ? el('div', { class: 'card-footer' }, footer) : null
  );
}

export function badge(text, variant = 'neutral') {
  return el('span', { class: `badge badge-${variant}` }, text);
}

export function alertBox({ title, message, variant = 'info', details = null, actions = [] }) {
  const symbols = { info: 'i', success: '\u2713', warning: '!', danger: '!' };
  return el('div', { class: `alert alert-${variant}` },
    el('span', { class: 'alert-icon', 'aria-hidden': 'true' }, symbols[variant] || 'i'),
    el('div', { class: 'alert-body' },
      title ? el('div', { class: 'alert-title' }, title) : null,
      message ? el('div', {}, message) : null,
      details ? el('div', { class: 'alert-details' }, details) : null,
      actions.length ? el('div', { class: 'row', style: { marginTop: '8px' } }, ...actions) : null
    )
  );
}

export function field(label, control, hint = null) {
  return el('label', { class: 'field' },
    el('span', { class: 'label' }, label),
    control,
    hint ? el('span', { class: 'hint' }, hint) : null
  );
}

export function select(options, props = {}) {
  const { value, ...rest } = props;
  const node = el('select', { class: 'select', ...rest });
  for (const option of options) {
    if (typeof option === 'string') node.append(el('option', { value: option }, option.toUpperCase()));
    else node.append(el('option', { value: option.value, disabled: option.disabled }, option.label));
  }
  if (value !== undefined) node.value = value;
  return node;
}

export function checkbox(label, checked = false, props = {}) {
  const input = el('input', { type: 'checkbox', checked, ...props });
  const row = el('label', { class: 'checkbox-row' }, input, el('span', {}, label));
  return { element: row, input };
}

export function switchRow({ title, description, checked = false, onChange }) {
  const input = el('input', { type: 'checkbox', checked, role: 'switch' });
  input.addEventListener('change', () => onChange?.(input.checked));
  return el('div', { class: 'switch-row' },
    el('div', { class: 'switch-copy' },
      el('div', { class: 'switch-title' }, title),
      description ? el('div', { class: 'switch-description' }, description) : null
    ),
    el('label', { class: 'switch' }, input, el('span', { class: 'switch-track' }))
  );
}

export function emptyState({ iconName = 'file', title, text, action = null }) {
  return el('div', { class: 'empty-state' },
    el('div', { class: 'empty-state-icon' }, icon(iconName, 22)),
    title ? el('div', { class: 'empty-state-title' }, title) : null,
    text ? el('div', { class: 'empty-state-text' }, text) : null,
    action
  );
}
