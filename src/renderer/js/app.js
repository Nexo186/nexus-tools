import { el, clear } from './components/dom.js';
import { icon } from './components/icons.js';
import { toolHeader } from './components/ui.js';
import { toastError } from './components/toast.js';
import { state } from './state.js';
import { startRouter, navigate, parseRoute } from './router.js';
import { TOOLS, CATEGORIES, getTool, getCategory, searchTools } from './registry.js';
import { renderHome } from './pages/home.js';
import { renderCategory } from './pages/category.js';
import { renderSettings } from './pages/settings.js';
import { renderAbout } from './pages/about.js';

const view = document.getElementById('view');
const nav = document.getElementById('nav');
const crumbs = document.getElementById('crumbs');
const themeToggle = document.getElementById('theme-toggle');
const searchTrigger = document.getElementById('search-trigger');
const mobileMenu = document.getElementById('mobile-menu');
const sidebar = document.getElementById('sidebar');
const sidebarScrim = document.getElementById('sidebar-scrim');

let cleanupRoute = null;
let searchOverlay = null;

function navLink({ href, label, iconName, key, external = false }) {
  return el('a', {
    class: 'nav-link',
    href,
    'data-nav': key
  }, el('span', { class: 'nav-icon' }, icon(iconName, 15)), el('span', { class: 'nav-label' }, label));
}

function buildNav() {
  clear(nav);
  nav.append(el('div', { class: 'nav-section' }, 'Workspace'));
  nav.append(navLink({ href: '#/home', label: 'Home', iconName: 'home', key: 'home' }));
  nav.append(el('div', { class: 'nav-section' }, 'Toolboxes'));
  for (const category of CATEGORIES) {
    nav.append(navLink({ href: `#/category/${category.id}`, label: category.name, iconName: category.icon, key: `category:${category.id}` }));
  }
  nav.append(el('div', { class: 'nav-section' }, 'Application'));
  nav.append(navLink({ href: '#/settings', label: 'Settings', iconName: 'settings', key: 'settings' }));
  nav.append(navLink({ href: '#/about', label: 'About', iconName: 'info', key: 'about' }));
}

function updateNav(route) {
  let activeKey = 'home';
  if (route.name === 'category') activeKey = `category:${route.id}`;
  else if (route.name === 'tool') {
    const tool = getTool(route.id);
    activeKey = tool ? `category:${tool.categoryId}` : 'home';
  } else if (route.name === 'settings') activeKey = 'settings';
  else if (route.name === 'about') activeKey = 'about';
  for (const link of nav.querySelectorAll('[data-nav]')) {
    const active = link.dataset.nav === activeKey;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function crumb(content, href = null, current = false) {
  const node = href ? el('a', { href, class: current ? 'crumb-current' : '' }, content) : el('span', { class: current ? 'crumb-current' : '' }, content);
  return node;
}

function updateCrumbs(route) {
  clear(crumbs);
  const parts = [];
  if (route.name === 'home') {
    parts.push(crumb('Workspace', null, true));
  } else if (route.name === 'category') {
    const category = getCategory(route.id);
    parts.push(crumb('Toolboxes', '#/home'));
    parts.push(crumb(category ? category.name : 'Unknown category', null, true));
  } else if (route.name === 'tool') {
    const tool = getTool(route.id);
    if (tool) {
      parts.push(crumb(tool.category, `#/category/${tool.categoryId}`));
      parts.push(crumb(tool.title, null, true));
    } else parts.push(crumb('Tool not found', null, true));
  } else if (route.name === 'settings') {
    parts.push(crumb('Application', '#/home'));
    parts.push(crumb('Settings', null, true));
  } else if (route.name === 'about') {
    parts.push(crumb('Application', '#/home'));
    parts.push(crumb('About', null, true));
  } else {
    parts.push(crumb('Workspace', null, true));
  }
  parts.forEach((part, index) => {
    if (index) crumbs.append(el('span', { class: 'crumb-sep' }, '/'));
    crumbs.append(part);
  });
}

async function renderRoute(route) {
  if (typeof cleanupRoute === 'function') {
    try {
      await cleanupRoute();
    } catch (error) {
      console.error(error);
    }
  }
  cleanupRoute = null;
  updateNav(route);
  updateCrumbs(route);
  closeSidebar();
  clear(view);
  const container = el('div', { class: 'view-inner' });
  view.append(container);

  try {
    if (route.name === 'home') {
      renderHome(container);
      document.title = 'NEXUS Tools';
    } else if (route.name === 'category') {
      const category = getCategory(route.id);
      if (!category) {
        container.append(el('div', { class: 'empty-state' }, 'That tool category does not exist.'));
      } else {
        renderCategory(container, category, { navigate });
        document.title = `${category.name} · NEXUS Tools`;
      }
    } else if (route.name === 'tool') {
      const tool = getTool(route.id);
      if (!tool) {
        container.append(el('div', { class: 'empty-state' }, 'That tool does not exist.'));
      } else {
        container.append(toolHeader(tool));
        const body = el('div', { class: 'tool-body' });
        container.append(body);
        cleanupRoute = await tool.render(body, { navigate });
        document.title = `${tool.title} · NEXUS Tools`;
        state.addRecent(tool.id).catch((error) => toastError(error));
      }
    } else if (route.name === 'settings') {
      renderSettings(container);
      document.title = 'Settings · NEXUS Tools';
    } else if (route.name === 'about') {
      await renderAbout(container);
      document.title = 'About · NEXUS Tools';
    } else {
      renderHome(container);
    }
  } catch (error) {
    container.append(el('div', { class: 'alert alert-danger' },
      el('span', { class: 'alert-icon' }, '!'),
      el('div', { class: 'alert-body' },
        el('div', { class: 'alert-title' }, 'This page could not be rendered'),
        el('div', {}, error.message || String(error))
      )
    ));
    toastError(error);
  }
  view.scrollTop = 0;
}

function closeSidebar() {
  sidebar.classList.remove('open');
  sidebarScrim.hidden = true;
  mobileMenu.setAttribute('aria-expanded', 'false');
}

function toggleSidebar() {
  const open = !sidebar.classList.contains('open');
  sidebar.classList.toggle('open', open);
  sidebarScrim.hidden = !open;
  mobileMenu.setAttribute('aria-expanded', String(open));
}

function updateThemeButton() {
  const light = state.settings.theme === 'light';
  themeToggle.replaceChildren(icon(light ? 'sun' : 'moon', 17));
  themeToggle.title = light ? 'Switch to dark theme' : 'Switch to light theme';
  themeToggle.setAttribute('aria-label', themeToggle.title);
}

function openSearch() {
  if (searchOverlay) return;
  let query = '';
  let activeIndex = 0;
  let results = [];

  const resultsHost = el('div', { class: 'search-results' });
  const input = el('input', { type: 'search', placeholder: 'Search tools…', 'aria-label': 'Search tools', autocomplete: 'off' });
  const panel = el('div', { class: 'search-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Search tools' },
    el('div', { class: 'search-field' }, icon('search', 17), input, el('span', { class: 'kbd' }, 'Esc')),
    resultsHost
  );
  const overlay = el('div', { class: 'search-palette' }, panel);
  document.getElementById('search-root').append(overlay);
  searchOverlay = overlay;

  function close() {
    overlay.remove();
    searchOverlay = null;
  }

  function renderResults() {
    results = searchTools(query);
    activeIndex = Math.min(activeIndex, Math.max(0, results.length - 1));
    clear(resultsHost);
    if (!results.length) {
      resultsHost.append(el('div', { class: 'search-empty' }, 'No tools match that search.'));
      return;
    }
    results.forEach((tool, index) => {
      const row = el('button', {
        class: `search-result ${index === activeIndex ? 'active' : ''}`,
        type: 'button',
        'data-index': index
      },
        el('span', { class: 'search-result-icon' }, icon(tool.icon, 16)),
        el('span', { class: 'search-result-copy' },
          el('span', { class: 'search-result-title' }, tool.title),
          el('span', { class: 'search-result-meta' }, `${tool.category} · ${tool.description.slice(0, 76)}${tool.description.length > 76 ? '…' : ''}`)
        ),
        el('span', { class: 'search-result-enter' }, '↵')
      );
      row.addEventListener('click', () => {
        close();
        navigate(`tool/${tool.id}`);
      });
      row.addEventListener('mousemove', () => {
        if (activeIndex !== index) {
          activeIndex = index;
          for (const item of resultsHost.querySelectorAll('.search-result')) item.classList.toggle('active', Number(item.dataset.index) === activeIndex);
        }
      });
      resultsHost.append(row);
    });
  }

  input.addEventListener('input', () => {
    query = input.value;
    activeIndex = 0;
    renderResults();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      activeIndex = Math.min(results.length - 1, activeIndex + 1);
      renderResults();
      resultsHost.querySelector('.search-result.active')?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      activeIndex = Math.max(0, activeIndex - 1);
      renderResults();
      resultsHost.querySelector('.search-result.active')?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const tool = results[activeIndex];
      if (tool) {
        close();
        navigate(`tool/${tool.id}`);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });
  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) close();
  });
  renderResults();
  input.focus();
}

async function boot() {
  try {
    await state.init();
  } catch (error) {
    view.append(el('div', { class: 'alert alert-danger', style: { margin: '30px auto', maxWidth: '700px' } },
      el('span', { class: 'alert-icon' }, '!'),
      el('div', { class: 'alert-body' },
        el('div', { class: 'alert-title' }, 'NEXUS Tools could not start'),
        el('div', {}, error.message || String(error))
      )
    ));
    return;
  }

  buildNav();
  updateThemeButton();
  themeToggle.addEventListener('click', async () => {
    try {
      await state.toggleTheme();
    } catch (error) {
      toastError(error);
    }
  });
  state.on('settings', updateThemeButton);

  mobileMenu.addEventListener('click', toggleSidebar);
  sidebarScrim.addEventListener('click', closeSidebar);
  nav.addEventListener('click', (event) => {
    if (event.target.closest('a')) closeSidebar();
  });

  searchTrigger.addEventListener('click', openSearch);
  window.addEventListener('keydown', (event) => {
    const modifier = event.ctrlKey || event.metaKey;
    if (modifier && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openSearch();
    } else if (modifier && event.key === ',') {
      event.preventDefault();
      navigate('settings');
    } else if (event.key === 'Escape') {
      closeSidebar();
    }
  });

  window.addEventListener('dragover', (event) => event.preventDefault());
  window.addEventListener('drop', (event) => event.preventDefault());

  if (window.nexus?.jobs?.onProgress) {
    window.nexus.jobs.onProgress((payload) => state.emit('job-progress', payload));
  }

  const isMac = window.nexus?.platform === 'darwin';
  const kbd = searchTrigger.querySelector('kbd');
  if (kbd) kbd.textContent = isMac ? '⌘ K' : 'Ctrl K';

  startRouter(renderRoute);
}

boot();
