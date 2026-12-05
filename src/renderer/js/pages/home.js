import { el, clear } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { TOOLS, CATEGORIES, getTool, searchTools } from '../registry.js';
import { state } from '../state.js';
import { toastError } from '../components/toast.js';

function toolCard(tool, { onFavoriteChange = null } = {}) {
  const favorite = state.isFavorite(tool.id);
  const fav = el('button', {
    class: `tool-card-fav ${favorite ? 'active' : ''}`,
    type: 'button',
    'aria-label': favorite ? `Remove ${tool.title} from favorites` : `Add ${tool.title} to favorites`,
    'aria-pressed': String(favorite),
    title: favorite ? 'Remove from favorites' : 'Add to favorites'
  }, icon('star', 15));
  fav.addEventListener('click', async (event) => {
    event.preventDefault();
    event.stopPropagation();
    try {
      const now = await state.toggleFavorite(tool.id);
      fav.classList.toggle('active', now);
      fav.setAttribute('aria-pressed', String(now));
      fav.setAttribute('aria-label', now ? `Remove ${tool.title} from favorites` : `Add ${tool.title} to favorites`);
      fav.title = now ? 'Remove from favorites' : 'Add to favorites';
      onFavoriteChange?.();
    } catch (error) {
      toastError(error);
    }
  });

  const card = el('article', { class: 'tool-card' },
    el('div', { class: 'tool-card-top' },
      el('div', { class: 'tool-card-icon' }, icon(tool.icon, 20)),
      fav
    ),
    el('a', { class: 'tool-card-title', href: `#/tool/${tool.id}` }, tool.title),
    el('p', { class: 'tool-card-description' }, tool.description),
    el('div', { class: 'tool-card-meta' }, icon(tool.categoryId === 'pdf-tools' ? 'pdf' : tool.icon, 12), tool.category)
  );
  card.addEventListener('click', (event) => {
    if (event.target.closest('button, a')) return;
    window.location.hash = `#/tool/${tool.id}`;
  });
  return card;
}

export function renderHome(container) {
  let query = '';
  let activeCategory = 'all';

  const favoritesSection = el('section', { class: 'home-section' });
  const recentSection = el('section', { class: 'home-section' });
  const allSection = el('section', { class: 'home-section' });
  const allGrid = el('div', { class: 'tool-grid' });
  const allCount = el('div', { class: 'home-section-note' });

  const searchInput = el('input', {
    type: 'search',
    placeholder: 'Search tools, categories or tasks…',
    'aria-label': 'Search tools'
  });
  searchInput.addEventListener('input', () => {
    query = searchInput.value;
    renderLists();
  });

  const categoryChips = el('div', { class: 'pill-list', style: { marginBottom: '14px' } });
  function renderCategoryChips() {
    clear(categoryChips);
    const all = el('button', { class: `btn btn-sm ${activeCategory === 'all' ? 'btn-primary' : ''}`, type: 'button' }, 'All tools');
    all.addEventListener('click', () => {
      activeCategory = 'all';
      renderCategoryChips();
      renderLists();
    });
    categoryChips.append(all);
    for (const category of CATEGORIES) {
      const button = el('button', { class: `btn btn-sm ${activeCategory === category.id ? 'btn-primary' : ''}`, type: 'button' }, icon(category.icon, 13), category.name);
      button.addEventListener('click', () => {
        activeCategory = category.id;
        renderCategoryChips();
        renderLists();
      });
      categoryChips.append(button);
    }
  }

  function filteredTools() {
    let tools = searchTools(query);
    if (activeCategory !== 'all') tools = tools.filter((tool) => tool.categoryId === activeCategory);
    return tools;
  }

  function renderLists() {
    const filtering = Boolean(query.trim()) || activeCategory !== 'all';
    const tools = filteredTools();

    const favorites = filtering ? [] : (state.settings.favorites || []).map(getTool).filter(Boolean);
    const recents = filtering ? [] : (state.settings.recentTools || []).map(getTool).filter(Boolean);
    favoritesSection.hidden = favorites.length === 0;
    recentSection.hidden = recents.length === 0;
    clear(favoritesSection);
    if (favorites.length) {
      favoritesSection.append(
        el('div', { class: 'home-section-head' }, el('h2', { class: 'home-section-title' }, 'Favorites'), el('span', { class: 'home-section-note' }, 'Your pinned tools')),
        el('div', { class: 'tool-grid' }, ...favorites.map((tool) => toolCard(tool, { onFavoriteChange: renderLists })))
      );
    }
    clear(recentSection);
    if (recents.length) {
      recentSection.append(
        el('div', { class: 'home-section-head' }, el('h2', { class: 'home-section-title' }, 'Recently used'), el('span', { class: 'home-section-note' }, 'Pick up where you left off')),
        el('div', { class: 'tool-grid' }, ...recents.map((tool) => toolCard(tool, { onFavoriteChange: renderLists })))
      );
    }

    clear(allGrid);
    allCount.textContent = `${tools.length} tool${tools.length === 1 ? '' : 's'}${query ? ` for “${query}”` : ''}`;
    if (!tools.length) {
      allGrid.append(el('div', { class: 'empty-state', style: { gridColumn: '1 / -1' } },
        el('div', { class: 'empty-state-title' }, 'No tools match'),
        el('div', { class: 'empty-state-text' }, 'Try a different search or category.')
      ));
    } else {
      for (const tool of tools) allGrid.append(toolCard(tool, { onFavoriteChange: renderLists }));
    }
  }

  const hero = el('section', { class: 'home-hero' },
    el('div', { class: 'home-hero-copy' },
      el('div', { class: 'hero-kicker' }, icon('sparkles', 13), 'Local-first utility suite'),
      el('h1', { class: 'hero-title' }, 'A dependable toolbox. ', el('span', {}, 'Nothing leaves your machine.')),
      el('p', { class: 'hero-text' }, 'Convert documents, repair PDFs, batch images, rename files, inspect JSON and clean text. Every operation works offline and only touches files you choose.'),
      el('div', { class: 'hero-actions' },
        el('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => searchInput.focus() }, icon('search', 15), 'Find a tool'),
        el('a', { class: 'btn btn-lg', href: '#/tool/converter' }, icon('convert', 15), 'Open converter')
      )
    ),
    el('div', { class: 'hero-panel' },
      el('div', { class: 'hero-metric' },
        el('div', { class: 'hero-metric-icon' }, icon('grid', 17)),
        el('div', {}, el('div', { class: 'hero-metric-value' }, String(TOOLS.length)), el('div', { class: 'hero-metric-label' }, 'working tools'))
      ),
      el('div', { class: 'hero-metric' },
        el('div', { class: 'hero-metric-icon' }, icon('lock', 17)),
        el('div', {}, el('div', { class: 'hero-metric-value' }, '0'), el('div', { class: 'hero-metric-label' }, 'files uploaded'))
      ),
      el('div', { class: 'hero-metric' },
        el('div', { class: 'hero-metric-icon' }, icon('zap', 17)),
        el('div', {}, el('div', { class: 'hero-metric-value' }, 'Offline'), el('div', { class: 'hero-metric-label' }, 'after install'))
      )
    )
  );

  const searchCard = el('div', {},
    el('div', { class: 'home-search' }, icon('search', 16), searchInput),
    categoryChips
  );

  allSection.append(
    el('div', { class: 'home-section-head' }, el('h2', { class: 'home-section-title' }, 'Tool directory'), allCount),
    allGrid
  );

  container.append(hero, searchCard, favoritesSection, recentSection, allSection);
  renderCategoryChips();
  renderLists();
}
