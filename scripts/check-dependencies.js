#!/usr/bin/env node
'use strict';

/**
 * NEXUS Tools dependency verifier.
 *
 * Checks the Node runtime, npm packages and optional external conversion
 * engines. External engines are optional: the built-in converter works
 * without them and the UI shows which extra capabilities they unlock.
 */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const soft = process.argv.includes('--soft');
const isWindows = process.platform === 'win32';

const REQUIRED_MODULES = [
  'docx',
  'fast-xml-parser',
  'html-to-text',
  'jszip',
  'mammoth',
  'markdown-it',
  'pdf-lib',
  'pdfjs-dist',
  'pdfkit',
  'sharp',
  'turndown',
  'zod'
];

const OPTIONAL_ENGINES = [
  {
    id: 'pandoc',
    names: ['pandoc'],
    purpose: 'Higher-fidelity Markdown/HTML/DOCX/ODT conversions.',
    install: {
      win32: 'winget install --id JohnMacFarlane.Pandoc',
      darwin: 'brew install pandoc',
      linux: 'sudo apt install pandoc   # or your distribution package'
    }
  },
  {
    id: 'libreoffice',
    names: isWindows ? ['soffice'] : ['soffice', 'libreoffice'],
    purpose: 'High-fidelity DOCX/ODT/RTF/PDF conversion through LibreOffice.',
    install: {
      win32: 'winget install --id TheDocumentFoundation.LibreOffice',
      darwin: 'brew install --cask libreoffice',
      linux: 'sudo apt install libreoffice   # or libreoffice-core'
    }
  },
  {
    id: 'pdftotext',
    names: ['pdftotext'],
    purpose: 'Optional faster PDF text extraction (the built-in extractor is used otherwise).',
    install: {
      win32: 'winget install --id Xpdf.XpdfReader',
      darwin: 'brew install poppler',
      linux: 'sudo apt install poppler-utils'
    }
  }
];

function commandExists(names) {
  for (const name of names) {
    const finder = isWindows ? 'where' : 'which';
    const result = spawnSync(finder, [name], { stdio: 'ignore', windowsHide: true });
    if (result.status === 0) {
      try {
        const locator = spawnSync(finder, [name], { encoding: 'utf8', windowsHide: true });
        const first = (locator.stdout || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean);
        if (first) return first;
      } catch {
        return name;
      }
      return name;
    }
  }
  return null;
}

function checkNode() {
  const major = Number(process.versions.node.split('.')[0]);
  return { ok: major >= 22, detail: `Node ${process.versions.node}`, hint: 'Install Node.js 22 or newer from https://nodejs.org/' };
}

function checkModule(name) {
  try {
    require.resolve(name, { paths: [root] });
    return { ok: true, detail: 'installed' };
  } catch {
    return { ok: false, detail: 'missing', hint: 'Run npm install (or install.bat / install.sh).' };
  }
}

function main() {
  let failed = false;
  const lines = [];
  lines.push('');
  lines.push('NEXUS Tools dependency check');
  lines.push('============================');
  lines.push('');

  const node = checkNode();
  lines.push(`${node.ok ? '[OK]  ' : '[FAIL]'} ${node.detail}`);
  if (!node.ok) {
    lines.push(`       ${node.hint}`);
    failed = true;
  }

  lines.push('');
  lines.push('JavaScript packages');
  lines.push('-------------------');
  for (const name of REQUIRED_MODULES) {
    const result = checkModule(name);
    if (!result.ok) failed = true;
    lines.push(`${result.ok ? '[OK]  ' : '[FAIL]'} ${name.padEnd(18)} ${result.detail}`);
    if (!result.ok && result.hint) lines.push(`       ${result.hint}`);
  }

  // Verify the native image dependency actually loads, not just resolves.
  try {
    const sharp = require(require.resolve('sharp', { paths: [root] }));
    const version = sharp.versions && sharp.versions.sharp ? sharp.versions.sharp : 'unknown';
    lines.push(`[OK]   sharp runtime       native module loads (sharp ${version})`);
  } catch (error) {
    failed = true;
    lines.push(`[FAIL] sharp runtime       ${error.message.split('\n')[0]}`);
    lines.push('       Reinstall dependencies for this platform: npm rebuild sharp');
  }

  lines.push('');
  lines.push('Optional external engines');
  lines.push('-------------------------');
  for (const engine of OPTIONAL_ENGINES) {
    const found = commandExists(engine.names);
    if (found) {
      lines.push(`[OK]   ${engine.id.padEnd(14)} ${found}`);
    } else {
      lines.push(`[--]   ${engine.id.padEnd(14)} not found (optional)`);
      lines.push(`       Unlocks: ${engine.purpose}`);
      lines.push(`       Install: ${engine.install[process.platform] || engine.install.linux}`);
    }
  }

  lines.push('');
  if (failed) {
    lines.push('Result: required dependencies are missing.');
    lines.push('Windows: run install.bat     Linux/macOS: run ./install.sh');
  } else {
    lines.push('Result: all required dependencies are available.');
    lines.push('The app works offline. Optional engines only add extra conversion paths.');
  }
  lines.push('');

  const output = lines.join('\n');
  if (failed && !soft) {
    console.error(output);
    process.exitCode = 1;
  } else {
    console.log(output);
  }
}

main();
