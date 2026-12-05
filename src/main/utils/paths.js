'use strict';

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const { NexusError } = require('./errors');

const MAX_INPUT_BYTES = 512 * 1024 * 1024; // 512 MiB
const LARGE_FILE_BYTES = 100 * 1024 * 1024;

function assertAbsolutePath(value, label = 'path') {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
    throw new NexusError('INVALID_PATH', `The ${label} is not valid.`);
  }
  if (!path.isAbsolute(value)) {
    throw new NexusError('INVALID_PATH', `The ${label} must be an absolute path.`);
  }
  return path.normalize(value);
}

async function statFile(filePath) {
  assertAbsolutePath(filePath, 'file path');
  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    throw new NexusError('FILE_NOT_FOUND', `The file could not be found: ${filePath}`);
  }
  if (!stat.isFile()) throw new NexusError('NOT_A_FILE', `This path is not a file: ${filePath}`);
  return stat;
}

async function assertReadableFile(filePath, { maxBytes = MAX_INPUT_BYTES } = {}) {
  const stat = await statFile(filePath);
  if (stat.size === 0) throw new NexusError('EMPTY_FILE', `The file is empty: ${path.basename(filePath)}`);
  if (stat.size > maxBytes) {
    throw new NexusError(
      'FILE_TOO_LARGE',
      `The file is too large to process safely (${formatBytes(stat.size)}). The limit is ${formatBytes(maxBytes)}.`
    );
  }
  try {
    await fsp.access(filePath, fs.constants.R_OK);
  } catch {
    throw new NexusError('PERMISSION_DENIED', `The file cannot be read (permission denied): ${path.basename(filePath)}`);
  }
  return stat;
}

async function ensureDirectory(dirPath) {
  assertAbsolutePath(dirPath, 'output directory');
  await fsp.mkdir(dirPath, { recursive: true });
  const stat = await fsp.stat(dirPath);
  if (!stat.isDirectory()) throw new NexusError('NOT_A_DIRECTORY', `Not a directory: ${dirPath}`);
  try {
    await fsp.access(dirPath, fs.constants.W_OK);
  } catch {
    throw new NexusError('PERMISSION_DENIED', `The output directory is not writable: ${dirPath}`);
  }
  return dirPath;
}

function sanitizeBaseName(name) {
  const cleaned = String(name || 'output')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .slice(0, 180);
  return cleaned || 'output';
}

function sanitizeExtension(ext) {
  const value = String(ext || '').replace(/^\./, '').toLowerCase();
  if (!/^[a-z0-9]{1,12}$/.test(value)) {
    throw new NexusError('INVALID_EXTENSION', `Invalid output extension: ${ext}`);
  }
  return value;
}

async function pathExists(target) {
  try {
    await fsp.access(target);
    return true;
  } catch {
    return false;
  }
}

/**
 * Choose an output path without ever overwriting silently.
 * mode=rename creates "name (1).ext"; mode=error reports the conflict;
 * mode=overwrite is only used after an explicit UI confirmation.
 */
async function resolveOutputPath({
  outputDir,
  baseName,
  extension,
  overwrite = false,
  conflictMode = 'rename',
  protectedPaths = []
}) {
  await ensureDirectory(outputDir);
  const ext = sanitizeExtension(extension);
  const base = sanitizeBaseName(baseName);
  const protectedSet = new Set(protectedPaths.map((p) => path.resolve(p).toLowerCase()));

  let candidate = path.join(outputDir, `${base}.${ext}`);
  const protectedCandidate = protectedSet.has(candidate.toLowerCase());
  if (protectedCandidate && overwrite) {
    throw new NexusError('OUTPUT_IS_INPUT', 'The output would replace an input file. Choose another output folder or name.');
  }
  if (!protectedCandidate && !(await pathExists(candidate))) return candidate;

  if (conflictMode === 'error' && !overwrite) {
    throw new NexusError('OUTPUT_EXISTS', `A file with that name already exists: ${candidate}`, { path: candidate });
  }
  if (overwrite) return candidate;

  for (let index = 1; index < 10000; index += 1) {
    candidate = path.join(outputDir, `${base} (${index}).${ext}`);
    if (protectedSet.has(candidate.toLowerCase())) continue;
    if (!(await pathExists(candidate))) return candidate;
  }
  throw new NexusError('OUTPUT_EXISTS', 'Could not find a free output file name.');
}

/**
 * Write an app-owned file (settings, undo manifest, explicit save dialog
 * target) atomically. The target is replaced: callers have already decided
 * that overwriting is intended.
 */
async function writeFileAtomic(targetPath, data) {
  const dir = path.dirname(targetPath);
  await ensureDirectory(dir);
  const temp = path.join(dir, `.nexus-${process.pid}-${crypto.randomBytes(6).toString('hex')}.tmp`);
  try {
    await fsp.writeFile(temp, data);
    try {
      await renameWithRetry(temp, targetPath);
    } catch (error) {
      if (error.code !== 'EEXIST' && error.code !== 'EPERM' && error.code !== 'EACCES') throw error;
      await fsp.rm(targetPath, { force: true });
      await renameWithRetry(temp, targetPath);
    }
  } catch (error) {
    await fsp.rm(temp, { force: true }).catch(() => {});
    if (error.code === 'EACCES') {
      throw new NexusError('PERMISSION_DENIED', `Permission denied while writing: ${targetPath}`);
    }
    if (error.code === 'EBUSY' || error.code === 'EPERM') {
      throw new NexusError('FILE_LOCKED', `The file is locked by another program: ${targetPath}`);
    }
    throw error;
  }
}

async function renameWithRetry(sourcePath, targetPath) {
  let lastError;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      await fsp.rename(sourcePath, targetPath);
      return;
    } catch (error) {
      lastError = error;
      // Windows antivirus/indexers and image codecs can briefly hold a handle.
      if (!['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100 + attempt * 50));
    }
  }
  throw lastError;
}

async function moveFileAtomic(sourcePath, targetPath, { overwrite = false } = {}) {
  if (!overwrite && (await pathExists(targetPath))) {
    throw new NexusError('OUTPUT_EXISTS', `The output file already exists: ${targetPath}`);
  }
  const targetDir = path.dirname(targetPath);
  await ensureDirectory(targetDir);
  let backup = null;
  if (overwrite && (await pathExists(targetPath))) {
    backup = path.join(targetDir, `.nexus-backup-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
    await renameWithRetry(targetPath, backup);
  }
  try {
    await renameWithRetry(sourcePath, targetPath);
    if (backup) await fsp.rm(backup, { force: true }).catch(() => {});
  } catch (error) {
    if (error.code === 'EXDEV') {
      try {
        await fsp.copyFile(sourcePath, targetPath);
        await fsp.rm(sourcePath, { force: true });
        if (backup) await fsp.rm(backup, { force: true }).catch(() => {});
        return;
      } catch (copyError) {
        await fsp.rm(targetPath, { force: true }).catch(() => {});
        if (backup) await renameWithRetry(backup, targetPath).catch(() => {});
        throw copyError;
      }
    }
    if (backup && !(await pathExists(targetPath))) {
      await renameWithRetry(backup, targetPath).catch(() => {});
    }
    if (error.code === 'EBUSY' || error.code === 'EPERM' || error.code === 'EACCES') {
      throw new NexusError('FILE_LOCKED', `The output file could not be written because it is locked: ${targetPath}`);
    }
    throw error;
  }
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = value / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(size >= 10 ? 1 : 2)} ${units[unit]}`;
}

async function fileFingerprint(filePath) {
  const stat = await fsp.stat(filePath);
  return { size: stat.size, mtimeMs: stat.mtimeMs };
}

module.exports = {
  MAX_INPUT_BYTES,
  LARGE_FILE_BYTES,
  assertAbsolutePath,
  assertReadableFile,
  ensureDirectory,
  sanitizeBaseName,
  sanitizeExtension,
  pathExists,
  resolveOutputPath,
  writeFileAtomic,
  moveFileAtomic,
  formatBytes,
  fileFingerprint
};
