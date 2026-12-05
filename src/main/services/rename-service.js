'use strict';

const fsp = require('node:fs').promises;
const path = require('node:path');
const crypto = require('node:crypto');
const { NexusError } = require('../utils/errors');
const { assertAbsolutePath, ensureDirectory, pathExists, writeFileAtomic } = require('../utils/paths');

const MAX_FILES = 5000;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

async function scanFolder(folder) {
  const normalized = assertAbsolutePath(folder, 'folder');
  let stat;
  try {
    stat = await fsp.stat(normalized);
  } catch {
    throw new NexusError('FILE_NOT_FOUND', `The folder could not be found: ${normalized}`);
  }
  if (!stat.isDirectory()) throw new NexusError('NOT_A_DIRECTORY', 'The selected path is not a folder.');
  const entries = await fsp.readdir(normalized, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (files.length >= MAX_FILES) {
      throw new NexusError('TOO_MANY_FILES', `This folder contains more than ${MAX_FILES} files. Choose a smaller folder.`);
    }
    if (entry.name.startsWith('.nexus-rename-')) continue;
    const filePath = path.join(normalized, entry.name);
    const info = await fsp.stat(filePath);
    files.push({
      name: entry.name,
      path: filePath,
      size: info.size,
      mtimeMs: info.mtimeMs,
      extension: path.extname(entry.name)
    });
  }
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  return { folder: normalized, files };
}

function padNumber(value, padding) {
  return String(value).padStart(Math.max(1, Math.min(12, Number(padding) || 1)), '0');
}

function formatDate(timestamp, format) {
  const date = new Date(timestamp);
  const tokens = {
    YYYY: String(date.getFullYear()),
    MM: String(date.getMonth() + 1).padStart(2, '0'),
    DD: String(date.getDate()).padStart(2, '0'),
    HH: String(date.getHours()).padStart(2, '0'),
    mm: String(date.getMinutes()).padStart(2, '0'),
    ss: String(date.getSeconds()).padStart(2, '0')
  };
  return String(format || 'YYYY-MM-DD').replace(/YYYY|MM|DD|HH|mm|ss/g, (token) => tokens[token]);
}

function applyCase(value, mode) {
  if (mode === 'lower') return value.toLowerCase();
  if (mode === 'upper') return value.toUpperCase();
  if (mode === 'title') {
    return value.replace(/\S+/g, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
  }
  return value;
}

function applyRules(file, rules, sequence) {
  const extension = path.extname(file.name);
  let base = path.basename(file.name, extension);
  let ext = extension;

  if (rules.find) {
    const find = String(rules.find);
    const replace = String(rules.replace ?? '');
    if (rules.useRegex) {
      try {
        const regex = new RegExp(find, rules.caseSensitive ? 'g' : 'gi');
        base = base.replace(regex, replace);
      } catch (error) {
        throw new NexusError('INVALID_REGEX', `Invalid regular expression: ${error.message}`);
      }
    } else if (rules.caseSensitive) {
      base = base.split(find).join(replace);
    } else {
      const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      base = base.replace(new RegExp(escaped, 'gi'), replace);
    }
  }

  base = applyCase(base, rules.caseMode || 'none');

  if (rules.prefix) base = `${rules.prefix}${base}`;
  if (rules.suffix) base = `${base}${rules.suffix}`;

  if (rules.numbering && rules.numbering.enabled) {
    const number = padNumber((Number(rules.numbering.start) || 1) + sequence, rules.numbering.padding);
    base = rules.numbering.position === 'prefix' ? `${number}-${base}` : `${base}-${number}`;
  }

  if (rules.date && rules.date.enabled) {
    const date = formatDate(file.mtimeMs, rules.date.format);
    base = rules.date.position === 'prefix' ? `${date}-${base}` : `${base}-${date}`;
  }

  if (rules.extension && rules.extension.enabled) {
    const value = String(rules.extension.value || '').trim();
    ext = value ? (value.startsWith('.') ? value : `.${value}`) : '';
  }

  return `${base}${ext}`;
}

function validateTargetName(name) {
  if (!name || name === '.' || name === '..') return 'The file name is empty.';
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(name)) return 'The name contains characters that are not allowed on Windows.';
  if (/[. ]$/.test(name)) return 'The name cannot end with a dot or a space.';
  if (WINDOWS_RESERVED.test(name)) return 'The name is reserved by Windows.';
  if (Buffer.byteLength(name, 'utf8') > 255) return 'The name is too long.';
  return null;
}

function nameKey(name) {
  return process.platform === 'linux' ? name : name.toLowerCase();
}

async function buildPlan(folder, fileNames, rules) {
  const scan = await scanFolder(folder);
  const selected = fileNames && fileNames.length
    ? scan.files.filter((file) => fileNames.includes(file.name))
    : scan.files;
  if (!selected.length) throw new NexusError('NO_FILES', 'No files are selected.');

  const selectedNames = new Set(selected.map((file) => file.name));
  const existing = new Set(scan.files.map((file) => nameKey(file.name)));
  const entries = selected.map((file, index) => {
    let target;
    try {
      target = applyRules(file, rules || {}, index);
    } catch (error) {
      return { from: file.name, to: file.name, status: 'invalid', reason: error.message };
    }
    const reason = validateTargetName(target);
    return {
      from: file.name,
      to: target,
      status: reason ? 'invalid' : target === file.name ? 'unchanged' : 'ok',
      reason: reason || null
    };
  });

  const finalNames = new Map();
  for (const entry of entries) {
    const final = entry.status === 'invalid' ? entry.from : entry.to;
    const key = nameKey(final);
    if (!finalNames.has(key)) finalNames.set(key, []);
    finalNames.get(key).push(entry);
  }
  for (const entry of entries) {
    if (entry.status !== 'ok') continue;
    const key = nameKey(entry.to);
    const duplicates = finalNames.get(key) || [];
    if (duplicates.length > 1) {
      entry.status = 'conflict';
      entry.reason = 'Another selected file would have the same name.';
    } else if (existing.has(key) && !selectedNames.has(entry.to)) {
      entry.status = 'conflict';
      entry.reason = 'A file with this name already exists and is not being renamed.';
    }
  }
  return {
    folder: scan.folder,
    entries,
    counts: {
      total: entries.length,
      ok: entries.filter((entry) => entry.status === 'ok').length,
      unchanged: entries.filter((entry) => entry.status === 'unchanged').length,
      conflict: entries.filter((entry) => entry.status === 'conflict').length,
      invalid: entries.filter((entry) => entry.status === 'invalid').length
    }
  };
}

async function renameWithRollback(entries, folder) {
  const token = crypto.randomBytes(5).toString('hex');
  const staged = [];
  const completed = [];
  try {
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      const tempName = `.nexus-rename-${token}-${index}`;
      const tempPath = path.join(folder, tempName);
      await fsp.rename(path.join(folder, entry.from), tempPath);
      staged.push({ entry, tempPath });
    }
    for (const item of staged) {
      const target = path.join(folder, item.entry.to);
      if (await pathExists(target)) throw new NexusError('OUTPUT_EXISTS', `The target already exists: ${item.entry.to}`);
      await fsp.rename(item.tempPath, target);
      completed.push(item);
    }
  } catch (error) {
    const rollbackErrors = [];
    for (const item of [...completed].reverse()) {
      try {
        await fsp.rename(path.join(folder, item.entry.to), path.join(folder, item.entry.from));
      } catch (rollbackError) {
        rollbackErrors.push(`${item.entry.to}: ${rollbackError.message}`);
      }
    }
    for (const item of [...staged].reverse()) {
      if (completed.includes(item)) continue;
      try {
        await fsp.rename(item.tempPath, path.join(folder, item.entry.from));
      } catch (rollbackError) {
        rollbackErrors.push(`${item.entry.from}: ${rollbackError.message}`);
      }
    }
    if (rollbackErrors.length) {
      throw new NexusError('RENAME_ROLLBACK_FAILED', `Renaming failed and some files could not be restored: ${rollbackErrors.join('; ')}`, {
        cause: error.message
      });
    }
    throw error;
  }
  return completed.map((item) => ({ from: item.entry.from, to: item.entry.to }));
}

async function applyRename({ folder, fileNames, rules, confirmed, undoDir }) {
  if (!confirmed) throw new NexusError('CONFIRMATION_REQUIRED', 'Confirm the rename preview before applying it.');
  const plan = await buildPlan(folder, fileNames, rules);
  const entries = plan.entries.filter((entry) => entry.status === 'ok');
  if (!entries.length) throw new NexusError('NO_CHANGES', 'There are no valid renames to apply.');
  const renamed = await renameWithRollback(entries, plan.folder);
  const manifest = {
    id: crypto.randomUUID(),
    folder: plan.folder,
    createdAt: new Date().toISOString(),
    entries: renamed
  };
  const targetDir = undoDir || path.join(plan.folder, '.nexus-undo');
  await ensureDirectory(targetDir);
  const file = path.join(targetDir, 'latest-rename.json');
  await writeFileAtomic(file, JSON.stringify(manifest, null, 2));
  return {
    renamed,
    skipped: plan.entries.filter((entry) => entry.status !== 'ok').map((entry) => ({ from: entry.from, status: entry.status, reason: entry.reason })),
    manifestPath: file,
    counts: { renamed: renamed.length }
  };
}

async function undoStatus(undoDir) {
  const file = path.join(undoDir, 'latest-rename.json');
  try {
    const manifest = JSON.parse(await fsp.readFile(file, 'utf8'));
    const conflicts = [];
    for (const entry of manifest.entries) {
      if (!(await pathExists(path.join(manifest.folder, entry.to)))) conflicts.push(`${entry.to} is missing`);
      else if (await pathExists(path.join(manifest.folder, entry.from))) conflicts.push(`${entry.from} already exists`);
    }
    return { available: conflicts.length === 0, manifest: { ...manifest, entries: manifest.entries }, conflicts };
  } catch {
    return { available: false, manifest: null, conflicts: [] };
  }
}

async function undoLastRename(undoDir) {
  const status = await undoStatus(undoDir);
  if (!status.manifest) throw new NexusError('NOTHING_TO_UNDO', 'There is no rename operation to undo.');
  if (!status.available) {
    throw new NexusError('UNDO_CONFLICT', `The last rename cannot be undone safely: ${status.conflicts.join('; ')}`);
  }
  const manifest = status.manifest;
  const entries = [...manifest.entries].reverse();
  const staged = [];
  const completed = [];
  const token = crypto.randomBytes(5).toString('hex');
  try {
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      const temp = path.join(manifest.folder, `.nexus-undo-${token}-${index}`);
      await fsp.rename(path.join(manifest.folder, entry.to), temp);
      staged.push({ entry, temp });
    }
    for (const item of staged) {
      const originalPath = path.join(manifest.folder, item.entry.from);
      await fsp.rename(item.temp, originalPath);
      completed.push({ ...item, originalPath });
    }
  } catch (error) {
    for (const item of [...completed].reverse()) {
      await fsp.rename(item.originalPath, path.join(manifest.folder, item.entry.to)).catch(() => {});
    }
    const completedTemps = new Set(completed.map((item) => item.temp));
    for (const item of [...staged].reverse()) {
      if (completedTemps.has(item.temp)) continue;
      await fsp.rename(item.temp, path.join(manifest.folder, item.entry.to)).catch(() => {});
    }
    throw new NexusError('UNDO_FAILED', `Undo failed: ${error.message}`);
  }
  await fsp.rm(path.join(undoDir, 'latest-rename.json'), { force: true });
  return { undone: manifest.entries.length, folder: manifest.folder };
}

module.exports = {
  scanFolder,
  buildPlan,
  applyRename,
  undoStatus,
  undoLastRename,
  applyRules,
  validateTargetName,
  formatDate
};
