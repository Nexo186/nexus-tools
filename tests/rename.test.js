'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');
const { scanFolder, buildPlan, applyRename, undoStatus, undoLastRename } = require('../src/main/services/rename-service');

async function setup(t) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-rename-test-'));
  t.after(() => fsp.rm(root, { recursive: true, force: true }));
  const folder = path.join(root, 'files');
  const undoDir = path.join(root, 'undo');
  await fsp.mkdir(path.join(folder, 'nested'), { recursive: true });
  await fsp.writeFile(path.join(folder, 'a.txt'), 'a');
  await fsp.writeFile(path.join(folder, 'b.txt'), 'b');
  await fsp.writeFile(path.join(folder, 'keep.txt'), 'keep');
  await fsp.writeFile(path.join(folder, 'nested', 'nested.txt'), 'nested');
  return { root, folder, undoDir };
}

const baseRules = {
  find: '',
  replace: '',
  prefix: 'doc-',
  suffix: '',
  caseMode: 'none',
  numbering: { enabled: true, start: 1, padding: 3, position: 'prefix' },
  date: { enabled: false },
  extension: { enabled: true, value: 'md' }
};

test('scan lists immediate files only, never subfolders', { timeout: 60000 }, async (t) => {
  const { folder } = await setup(t);
  const scan = await scanFolder(folder);
  assert.deepEqual(scan.files.map((file) => file.name).sort(), ['a.txt', 'b.txt', 'keep.txt']);
});

test('preview applies rules and detects conflicts and duplicates', { timeout: 60000 }, async (t) => {
  const { folder } = await setup(t);
  const plan = await buildPlan(folder, ['a.txt', 'b.txt'], baseRules);
  assert.deepEqual(plan.entries.map((entry) => entry.to), ['001-doc-a.md', '002-doc-b.md']);
  assert.equal(plan.counts.ok, 2);

  const conflict = await buildPlan(folder, ['a.txt'], {
    ...baseRules,
    find: 'a',
    replace: 'keep',
    prefix: '',
    numbering: { enabled: false },
    extension: { enabled: true, value: 'txt' }
  });
  assert.equal(conflict.entries[0].status, 'conflict');

  const duplicate = await buildPlan(folder, ['a.txt', 'b.txt'], { ...baseRules, find: '^[ab]', useRegex: true, replace: 'same', numbering: { enabled: false }, extension: { enabled: true, value: 'txt' } });
  assert.equal(duplicate.counts.conflict, 2);

  const invalid = await buildPlan(folder, ['a.txt'], { ...baseRules, suffix: '?' });
  assert.equal(invalid.entries[0].status, 'invalid');
});

test('apply requires confirmation, renames safely and can be undone', { timeout: 60000 }, async (t) => {
  const { folder, undoDir } = await setup(t);
  await assert.rejects(
    applyRename({ folder, fileNames: ['a.txt', 'b.txt'], rules: baseRules, confirmed: false, undoDir }),
    (error) => error.code === 'CONFIRMATION_REQUIRED'
  );
  const result = await applyRename({ folder, fileNames: ['a.txt', 'b.txt'], rules: baseRules, confirmed: true, undoDir });
  assert.equal(result.counts.renamed, 2);
  const names = (await fsp.readdir(folder)).sort();
  assert.ok(names.includes('001-doc-a.md'));
  assert.ok(names.includes('002-doc-b.md'));
  assert.ok(!names.includes('a.txt'));

  const status = await undoStatus(undoDir);
  assert.equal(status.available, true);
  assert.equal(status.manifest.entries.length, 2);

  const undone = await undoLastRename(undoDir);
  assert.equal(undone.undone, 2);
  const restored = (await fsp.readdir(folder)).sort();
  assert.deepEqual(restored, ['a.txt', 'b.txt', 'keep.txt', 'nested']);
});

test('undo refuses to overwrite a recreated original name', { timeout: 60000 }, async (t) => {
  const { folder, undoDir } = await setup(t);
  await applyRename({ folder, fileNames: ['a.txt'], rules: baseRules, confirmed: true, undoDir });
  await fsp.writeFile(path.join(folder, 'a.txt'), 'recreated');
  const status = await undoStatus(undoDir);
  assert.equal(status.available, false);
  await assert.rejects(undoLastRename(undoDir), (error) => error.code === 'UNDO_CONFLICT');
});

test('rules support date tokens and case changes', { timeout: 60000 }, async (t) => {
  const { folder } = await setup(t);
  const plan = await buildPlan(folder, ['a.txt'], {
    ...baseRules,
    prefix: '',
    numbering: { enabled: false },
    date: { enabled: true, format: 'YYYY-MM-DD', position: 'prefix' },
    extension: { enabled: false },
    caseMode: 'upper'
  });
  assert.match(plan.entries[0].to, /^\d{4}-\d{2}-\d{2}-A\.txt$/);
});
