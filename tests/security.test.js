'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fsp = require('node:fs').promises;
const os = require('node:os');
const path = require('node:path');
const { PathAuthorizer } = require('../src/main/security/authorization');
const { SettingsStore } = require('../src/main/settings/settings-store');

async function tempDir(t) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-security-test-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('paths must be explicitly authorized', { timeout: 60000 }, async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'file.txt');
  const other = path.join(dir, 'other.txt');
  await fsp.writeFile(file, 'ok');
  await fsp.writeFile(other, 'no');
  const authorizer = new PathAuthorizer();
  assert.throws(() => authorizer.assertFile(file), (error) => error.code === 'PATH_NOT_AUTHORIZED');
  authorizer.authorizeFile(file);
  assert.equal(authorizer.assertFile(file), file);
  assert.throws(() => authorizer.assertFile(other), (error) => error.code === 'PATH_NOT_AUTHORIZED');
  assert.throws(() => authorizer.assertDirectory(dir), (error) => error.code === 'PATH_NOT_AUTHORIZED');
  authorizer.authorizeDirectory(dir);
  assert.equal(authorizer.assertDirectory(dir), dir);
  assert.equal(authorizer.assertFile(other), other);
});

test('dropped paths are authorized only if they exist', { timeout: 60000 }, async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'dropped.txt');
  await fsp.writeFile(file, 'dropped');
  const authorizer = new PathAuthorizer();
  assert.equal(await authorizer.authorizeDroppedFile(file), file);
  await assert.rejects(authorizer.authorizeDroppedFile(path.join(dir, 'missing.txt')), (error) => error.code === 'FILE_NOT_FOUND');
});

test('settings merge known values, ignore unknown keys and survive corruption', { timeout: 60000 }, async (t) => {
  const dir = await tempDir(t);
  const store = new SettingsStore(dir);
  const defaults = await store.load();
  assert.equal(defaults.theme, 'dark');
  const updated = await store.update({ theme: 'light', favorite: ['ignored'], favorites: ['converter'], converter: { outputFormat: 'md' } });
  assert.equal(updated.theme, 'light');
  assert.deepEqual(updated.favorites, ['converter']);
  assert.equal(updated.converter.outputFormat, 'md');
  assert.equal(updated.converter.preferExternalEngines, false);
  assert.equal(updated.favorite, undefined);

  await store.addRecentTool('pdf');
  assert.deepEqual(store.values.recentTools, ['pdf']);
  const toggled = await store.toggleFavorite('pdf');
  assert.equal(toggled.favorites.includes('pdf'), true);
  assert.deepEqual(store.values.favorites.sort(), ['converter', 'pdf'].sort());

  await fsp.writeFile(path.join(dir, 'settings.json'), '{broken json');
  const recovered = new SettingsStore(dir);
  const value = await recovered.load();
  assert.equal(value.theme, 'dark');
});
