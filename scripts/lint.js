#!/usr/bin/env node
'use strict';

/**
 * Dependency-free project lint.
 *
 * - Syntax-checks every JavaScript source file with the right module type.
 * - Validates JSON files.
 * - Enforces the line endings shell scripts need on their target platform.
 */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', 'release', 'dist', 'build', 'test-data', '.git']);
const ESM_DIRS = ['src/renderer', 'src/shared'];

async function walk(dir, out = []) {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.github') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      await walk(full, out);
    } else if (/\.(js|mjs|cjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function isEsm(file) {
  const relative = path.relative(root, file).split(path.sep).join('/');
  if (relative.endsWith('.mjs')) return true;
  if (relative.endsWith('.cjs')) return false;
  return ESM_DIRS.some((dir) => relative.startsWith(`${dir}/`));
}

function check(file, asEsm, tempDir) {
  if (!asEsm) {
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8', windowsHide: true });
    return result.status === 0 ? null : (result.stderr || result.stdout || 'syntax error').trim();
  }
  const temp = path.join(tempDir, `${path.basename(file, path.extname(file))}-${Math.random().toString(16).slice(2)}.mjs`);
  fs.copyFileSync(file, temp);
  const result = spawnSync(process.execPath, ['--check', temp], { encoding: 'utf8', windowsHide: true });
  fs.rmSync(temp, { force: true });
  return result.status === 0 ? null : (result.stderr || result.stdout || 'syntax error').trim();
}

async function main() {
  const problems = [];
  const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-lint-'));
  try {
    const files = await walk(root);
    for (const file of files) {
      const error = check(file, isEsm(file), tempDir);
      if (error) problems.push(`${path.relative(root, file)}\n    ${error.split('\n').slice(0, 4).join('\n    ')}`);
    }

    for (const jsonFile of ['package.json']) {
      try {
        JSON.parse(await fsp.readFile(path.join(root, jsonFile), 'utf8'));
      } catch (error) {
        problems.push(`${jsonFile}: invalid JSON (${error.message})`);
      }
    }

    const bat = await fsp.readFile(path.join(root, 'install.bat'));
    if (!bat.includes(Buffer.from('\r\n'))) problems.push('install.bat must use CRLF line endings on Windows.');
    const sh = await fsp.readFile(path.join(root, 'install.sh'));
    if (sh.includes(Buffer.from('\r\n'))) problems.push('install.sh must use LF line endings on Unix.');

    if (problems.length) {
      console.error(`Lint failed (${problems.length} problem${problems.length === 1 ? '' : 's'}):\n`);
      for (const problem of problems) console.error(`  ${problem}\n`);
      process.exitCode = 1;
    } else {
      console.log(`Lint passed: ${files.length} JavaScript files checked.`);
    }
  } finally {
    await fsp.rm(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
