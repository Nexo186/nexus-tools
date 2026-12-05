'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { NexusError } = require('../../utils/errors');
const { getEngine } = require('../../dependencies/dependency-check');

const PANDOC_FORMATS = {
  txt: 'plain',
  md: 'gfm',
  html: 'html',
  docx: 'docx',
  odt: 'odt',
  rtf: 'rtf'
};

function runProcess(command, args, { timeoutMs = 120000, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      settled = true;
      reject(new NexusError('ENGINE_TIMEOUT', `${path.basename(command)} did not finish within ${Math.round(timeoutMs / 1000)} seconds.`));
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new NexusError('ENGINE_NOT_FOUND', `Could not start ${path.basename(command)}: ${error.message}`));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else {
        reject(
          new NexusError(
            'ENGINE_FAILED',
            `${path.basename(command)} could not convert this file (exit code ${code}).`,
            (stderr || stdout).trim().slice(-1500) || null
          )
        );
      }
    });
  });
}

async function convertWithPandoc({ inputPath, outputPath, from, to }) {
  const engine = getEngine('pandoc');
  if (!engine || !engine.available) {
    throw new NexusError('ENGINE_MISSING', 'Pandoc is not installed.');
  }
  const fromFormat = PANDOC_FORMATS[from];
  const toFormat = PANDOC_FORMATS[to];
  if (!fromFormat || !toFormat) throw new NexusError('UNSUPPORTED_CONVERSION', 'Pandoc does not support this conversion path.');
  const result = await runProcess(engine.location || 'pandoc', [
    inputPath,
    '--from', fromFormat,
    '--to', toFormat,
    '--output', outputPath,
    '--standalone'
  ]);
  if (!(await fsp.stat(outputPath).catch(() => null))) {
    throw new NexusError('ENGINE_FAILED', 'Pandoc did not produce an output file.');
  }
  return { engine: 'pandoc', warnings: result.stderr.trim() ? [result.stderr.trim().slice(0, 500)] : [] };
}

const LIBREOFFICE_FILTERS = {
  pdf: 'pdf',
  docx: 'docx',
  odt: 'odt',
  rtf: 'rtf',
  txt: 'txt',
  html: 'html'
};

async function convertWithLibreOffice({ inputPath, outputDir, from, to }) {
  const engine = getEngine('libreoffice');
  if (!engine || !engine.available) {
    throw new NexusError('ENGINE_MISSING', 'LibreOffice is not installed.');
  }
  const filter = LIBREOFFICE_FILTERS[to];
  if (!filter) throw new NexusError('UNSUPPORTED_CONVERSION', `LibreOffice cannot write .${to} in NEXUS Tools.`);
  const profile = path.join(outputDir, `.lo-profile-${process.pid}-${Date.now()}`);
  const args = [
    `-env:UserInstallation=${pathToFileURL(profile).href}`,
    '--headless',
    '--nologo',
    '--nodefault',
    '--nolockcheck',
    '--convert-to', filter,
    '--outdir', outputDir,
    inputPath
  ];
  try {
    await runProcess(engine.location || 'soffice', args, { timeoutMs: 180000, cwd: outputDir });
  } finally {
    await fsp.rm(profile, { recursive: true, force: true }).catch(() => {});
  }
  const base = path.basename(inputPath, path.extname(inputPath));
  const expected = path.join(outputDir, `${base}.${to}`);
  if (await fsp.stat(expected).catch(() => null)) return { engine: 'libreoffice', outputPath: expected, warnings: [] };
  const entries = await fsp.readdir(outputDir).catch(() => []);
  const candidate = entries.find((name) => path.extname(name).toLowerCase() === `.${to}`);
  if (!candidate) throw new NexusError('ENGINE_FAILED', 'LibreOffice did not produce an output file.');
  return { engine: 'libreoffice', outputPath: path.join(outputDir, candidate), warnings: [] };
}

async function convertWithExternal(engineId, options) {
  if (engineId === 'pandoc') return convertWithPandoc(options);
  if (engineId === 'libreoffice') return convertWithLibreOffice(options);
  throw new NexusError('ENGINE_MISSING', `Unknown conversion engine: ${engineId}`);
}

module.exports = { convertWithExternal, runProcess, PANDOC_FORMATS, LIBREOFFICE_FILTERS };
