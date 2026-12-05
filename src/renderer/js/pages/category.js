import { el } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { getToolsByCategory } from '../registry.js';
import { state } from '../state.js';
import { toastError } from '../components/toast.js';

function toolCard(tool) {
  const favorite = state.isFavorite(tool.id);
  const fav = el('button', {
    class: `tool-card-fav ${favorite ? 'active' : ''}`,
    type: 'button',
    'aria-label': favorite ? 'Remove from favorites' : 'Add to favorites',
    'aria-pressed': String(favorite)
  }, icon('star', 15));
  fav.addEventListener('click', async (event) => {
    event.preventDefault();
    try {
      const now = await state.toggleFavorite(tool.id);
      fav.classList.toggle('active', now);
      fav.setAttribute('aria-pressed', String(now));
    } catch (error) {
      toastError(error);
    }
  });
  return el('article', { class: 'tool-card' },
    el('div', { class: 'tool-card-top' }, el('div', { class: 'tool-card-icon' }, icon(tool.icon, 20)), fav),
    el('a', { class: 'tool-card-title', href: `#/tool/${tool.id}` }, tool.title),
    el('p', { class: 'tool-card-description' }, tool.description),
    el('div', { class: 'tool-card-meta' }, icon(tool.icon, 12), tool.category)
  );
}

export function renderCategory(container, category, { navigate } = {}) {
  const tools = getToolsByCategory(category.id);
  container.append(
    el('section', { class: 'category-hero' },
      el('div', { class: 'category-hero-icon' }, icon(category.icon, 26)),
      el('div', {},
        el('h1', { class: 'category-hero-title' }, category.name),
        el('p', { class: 'category-hero-text' }, category.description)
      )
    ),
    el('div', { class: 'tool-grid' }, ...tools.map(toolCard)),
    el('div', { style: { marginTop: '20px' } },
      el('button', { class: 'btn', type: 'button', onclick: () => navigate?.('home') }, icon('home', 14), 'Back to all tools')
    )
  );
}
