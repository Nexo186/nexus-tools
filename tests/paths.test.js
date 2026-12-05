'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fsp = require('node:fs').promises;
const os = require('node:os');
const path = require('node:path');
const {
  assertAbsolutePath,
  resolveOutputPath,
  moveFileAtomic,
  writeFileAtomic,
  sanitizeBaseName,
  sanitizeExtension
} = require('../src/main/utils/paths');

async function tempDir(t) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-paths-test-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('absolute paths are required and NUL bytes rejected', () => {
  assert.throws(() => assertAbsolutePath('relative/file.txt'), (error) => error.code === 'INVALID_PATH');
  assert.throws(() => assertAbsolutePath(''), (error) => error.code === 'INVALID_PATH');
  assert.throws(() => assertAbsolutePath(path.join(os.tmpdir(), 'a\0b')), (error) => error.code === 'INVALID_PATH');
  assert.ok(assertAbsolutePath(path.join(os.tmpdir(), 'ok.txt')));
});

test('names and extensions are sanitized', () => {
  assert.equal(sanitizeBaseName('a/b\\c:d*e?.txt'), 'a_b_c_d_e_.txt');
  assert.equal(sanitizeBaseName('   '), 'output');
  assert.equal(sanitizeExtension('.PDF'), 'pdf');
  assert.throws(() => sanitizeExtension('../evil'), (error) => error.code === 'INVALID_EXTENSION');
});

test('resolveOutputPath never returns a protected input and renames collisions', { timeout: 60000 }, async (t) => {
  const dir = await tempDir(t);
  const input = path.join(dir, 'report.pdf');
  await fsp.writeFile(input, 'input');
  await assert.rejects(
    resolveOutputPath({ outputDir: dir, baseName: 'report', extension: 'pdf', protectedPaths: [input], overwrite: true }),
    (error) => error.code === 'OUTPUT_IS_INPUT'
  );
  const first = await resolveOutputPath({ outputDir: dir, baseName: 'report', extension: 'pdf', protectedPaths: [input] });
  assert.notEqual(first.toLowerCase(), input.toLowerCase());
  assert.match(path.basename(first), /report \(1\)\.pdf$/);
  await fsp.writeFile(first, 'existing');
  const second = await resolveOutputPath({ outputDir: dir, baseName: 'report', extension: 'pdf', protectedPaths: [input] });
  assert.notEqual(second, first);
  assert.match(path.basename(second), /report \(2\)\.pdf$/);
  await assert.rejects(
    resolveOutputPath({ outputDir: dir, baseName: 'report', extension: 'pdf', conflictMode: 'error' }),
    (error) => error.code === 'OUTPUT_EXISTS'
  );
});

test('moveFileAtomic refuses silent overwrite and replaces only when asked', { timeout: 60000 }, async (t) => {
  const dir = await tempDir(t);
  const source = path.join(dir, 'source.txt');
  const target = path.join(dir, 'target.txt');
  await fsp.writeFile(source, 'new');
  await fsp.writeFile(target, 'old');
  await assert.rejects(moveFileAtomic(source, target), (error) => error.code === 'OUTPUT_EXISTS');
  assert.equal(await fsp.readFile(target, 'utf8'), 'old');
  await moveFileAtomic(source, target, { overwrite: true });
  assert.equal(await fsp.readFile(target, 'utf8'), 'new');
  await assert.rejects(fsp.access(source));
});

test('writeFileAtomic replaces existing app-owned files', { timeout: 60000 }, async (t) => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'settings.json');
  await writeFileAtomic(file, '{"a":1}');
  await writeFileAtomic(file, '{"a":2}');
  assert.equal(await fsp.readFile(file, 'utf8'), '{"a":2}');
  assert.deepEqual((await fsp.readdir(dir)).filter((name) => name.startsWith('.nexus-')), []);
});
