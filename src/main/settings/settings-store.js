'use strict';

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { writeFileAtomic } = require('../utils/paths');

const DEFAULT_SETTINGS = Object.freeze({
  theme: 'dark',
  favorites: [],
  recentTools: [],
  lastOutputDir: null,
  converter: {
    outputFormat: 'txt',
    preferExternalEngines: false
  },
  images: {
    format: 'png',
    quality: 82
  },
  pdf: {
    lastOperation: 'merge'
  },
  rename: {
    lastFolder: null
  },
  advanced: {
    keepMetadata: false
  }
});

function mergeSettings(base, update) {
  if (!update || typeof update !== 'object' || Array.isArray(update)) return base;
  const merged = { ...base };
  for (const [key, value] of Object.entries(update)) {
    if (!(key in base)) continue;
    if (value && typeof value === 'object' && !Array.isArray(value) && base[key] && typeof base[key] === 'object' && !Array.isArray(base[key])) {
      merged[key] = mergeSettings(base[key], value);
    } else if (value === null || ['string', 'number', 'boolean'].includes(typeof value) || Array.isArray(value)) {
      merged[key] = Array.isArray(value) ? value.filter((v) => typeof v === 'string').slice(0, 100) : value;
    }
  }
  return merged;
}

class SettingsStore {
  constructor(userDataDir) {
    this.file = path.join(userDataDir, 'settings.json');
    this.values = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    this.loaded = false;
  }

  async load() {
    if (this.loaded) return this.values;
    try {
      const raw = await fsp.readFile(this.file, 'utf8');
      this.values = mergeSettings(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), JSON.parse(raw));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        // Corrupted settings are ignored, never allowed to prevent startup.
        this.values = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
      }
    }
    this.loaded = true;
    return this.values;
  }

  async get() {
    return this.load();
  }

  async update(patch) {
    await this.load();
    this.values = mergeSettings(this.values, patch);
    await fsp.mkdir(path.dirname(this.file), { recursive: true });
    await writeFileAtomic(this.file, JSON.stringify(this.values, null, 2));
    return this.values;
  }

  async addRecentTool(toolId) {
    if (typeof toolId !== 'string' || !/^[a-z0-9-]{1,60}$/.test(toolId)) return this.values;
    await this.load();
    const recents = [toolId, ...this.values.recentTools.filter((id) => id !== toolId)].slice(0, 8);
    return this.update({ recentTools: recents });
  }

  async toggleFavorite(toolId) {
    if (typeof toolId !== 'string' || !/^[a-z0-9-]{1,60}$/.test(toolId)) return this.values;
    await this.load();
    const exists = this.values.favorites.includes(toolId);
    const favorites = exists
      ? this.values.favorites.filter((id) => id !== toolId)
      : [...this.values.favorites, toolId].slice(0, 100);
    return this.update({ favorites });
  }
}

module.exports = { SettingsStore, DEFAULT_SETTINGS, mergeSettings };
