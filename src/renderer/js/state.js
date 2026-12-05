import { unwrap, requireBridge } from './bridge.js';

class Store {
  constructor() {
    this.settings = {
      theme: 'dark',
      favorites: [],
      recentTools: [],
      lastOutputDir: null,
      converter: { outputFormat: 'txt', preferExternalEngines: false },
      images: { format: 'png', quality: 82 },
      pdf: { lastOperation: 'merge' },
      rename: { lastFolder: null },
      advanced: { keepMetadata: false }
    };
    this.dependencies = null;
    this.listeners = new Map();
    this.ready = false;
  }

  on(event, callback) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(callback);
    return () => this.listeners.get(event)?.delete(callback);
  }

  emit(event, payload) {
    for (const callback of this.listeners.get(event) || []) {
      try {
        callback(payload);
      } catch (error) {
        console.error(error);
      }
    }
  }

  async init() {
    const bridge = requireBridge();
    this.settings = await unwrap(bridge.settings.get());
    this.applyTheme();
    this.ready = true;
    this.emit('settings', this.settings);
    return this.settings;
  }

  applyTheme() {
    document.documentElement.dataset.theme = this.settings.theme === 'light' ? 'light' : 'dark';
    document.documentElement.style.colorScheme = this.settings.theme === 'light' ? 'light' : 'dark';
  }

  async updateSettings(patch) {
    const bridge = requireBridge();
    this.settings = await unwrap(bridge.settings.update(patch));
    this.applyTheme();
    this.emit('settings', this.settings);
    return this.settings;
  }

  async toggleFavorite(toolId) {
    const bridge = requireBridge();
    this.settings = await unwrap(bridge.settings.toggleFavorite(toolId));
    this.emit('settings', this.settings);
    this.emit('favorites', this.settings.favorites);
    return this.settings.favorites.includes(toolId);
  }

  isFavorite(toolId) {
    return (this.settings.favorites || []).includes(toolId);
  }

  async addRecent(toolId) {
    const bridge = requireBridge();
    const current = this.settings.recentTools || [];
    if (current[0] === toolId) return;
    this.settings = await unwrap(bridge.settings.addRecent(toolId));
    this.emit('settings', this.settings);
  }

  async refreshDependencies() {
    const bridge = requireBridge();
    this.dependencies = await unwrap(bridge.app.dependencies());
    this.emit('dependencies', this.dependencies);
    return this.dependencies;
  }

  async toggleTheme() {
    const next = this.settings.theme === 'light' ? 'dark' : 'light';
    return this.updateSettings({ theme: next });
  }
}

export const state = new Store();
