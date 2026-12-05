'use strict';

const fsp = require('node:fs').promises;
const path = require('node:path');
const { NexusError, toUserError } = require('../../utils/errors');
const { assertReadableFile, resolveOutputPath, moveFileAtomic, formatBytes, LARGE_FILE_BYTES } = require('../../utils/paths');
const { withTempDir } = require('../../utils/temp');
const { detectExternalEngines } = require('../../dependencies/dependency-check');
const {
  DOCUMENT_FORMATS,
  normalizeFormat,
  detectFormat,
  assertExtensionMatchesDetection
} = require('./formats');
const { readDocument } = require('./readers');
const { writeDocument } = require('./writers');
const { validateOutput } = require('./validate');
const { getCapabilities, findCapability, qualityFor, noteFor } = require('./registry');
const { convertWithExternal } = require('./external');

function unsupportedMessage(from, to, capabilities) {
  const targets = capabilities.filter((capability) => capability.from === from).map((capability) => capability.to);
  const unique = [...new Set(targets)];
  const suffix = unique.length ? ` Supported targets from ${from}: ${unique.join(', ')}.` : '';
  return `Converting ${from} to ${to} is not supported.${suffix}`;
}

async function convertFile({
  inputPath,
  outputDir,
  targetFormat,
  overwrite = false,
  preferExternal = false,
  outputBaseName = null,
  signal
} = {}) {
  if (signal && signal.aborted) throw new NexusError('CANCELLED', 'The conversion was cancelled.');
  const stat = await assertReadableFile(inputPath);
  const target = normalizeFormat(targetFormat);
  if (!target) throw new NexusError('UNSUPPORTED_FORMAT', `Unknown output format: ${targetFormat}`);
  const buffer = await fsp.readFile(inputPath);
  const detection = await detectFormat(inputPath, buffer);
  assertExtensionMatchesDetection(detection, inputPath);
  if (signal && signal.aborted) throw new NexusError('CANCELLED', 'The conversion was cancelled.');

  const engines = detectExternalEngines();
  const capabilities = getCapabilities(engines);
  const capability = findCapability(capabilities, detection.format, target, { preferExternal });
  if (!capability) {
    throw new NexusError('UNSUPPORTED_CONVERSION', unsupportedMessage(detection.format, target, capabilities), {
      from: detection.format,
      to: target
    });
  }

  const baseName = outputBaseName || path.basename(inputPath, path.extname(inputPath));
  const outputPath = await resolveOutputPath({
    outputDir,
    baseName,
    extension: target,
    overwrite,
    conflictMode: overwrite ? 'overwrite' : 'rename',
    protectedPaths: [inputPath]
  });

  const started = Date.now();
  const warnings = [];
  if (detection.mismatch) {
    warnings.push(
      `The file extension (.${detection.extensionFormat}) does not match its contents (${DOCUMENT_FORMATS[detection.format].label}); the contents were used.`
    );
  }
  if (stat.size > LARGE_FILE_BYTES) warnings.push(`Large input (${formatBytes(stat.size)}); processing may take a while.`);

  const result = await withTempDir(async (tempDir) => {
    let tempFile = path.join(tempDir, `output.${target}`);
    let engineUsed = capability.engine;
    let engineError = null;

    if (capability.engine !== 'builtin') {
      try {
        const externalResult = await convertWithExternal(capability.engine, {
          inputPath,
          outputPath: tempFile,
          outputDir: tempDir,
          from: detection.format,
          to: target
        });
        tempFile = externalResult.outputPath;
        warnings.push(...(externalResult.warnings || []));
      } catch (error) {
        const fallback = findCapability(capabilities, detection.format, target, { preferExternal: false });
        if (!fallback || fallback.engine !== 'builtin') throw error;
        engineError = toUserError(error);
        engineUsed = 'builtin';
        warnings.push(`${capability.engineLabel} conversion failed; the built-in converter was used instead. ${engineError.message}`);
        tempFile = path.join(tempDir, `fallback.${target}`);
      }
    }

    if (engineUsed === 'builtin') {
      if (signal && signal.aborted) throw new NexusError('CANCELLED', 'The conversion was cancelled.');
      const model = await readDocument(inputPath, { format: detection.format, buffer });
      warnings.push(...model.warnings);
      await writeDocument(model, target, tempFile);
    }

    if (signal && signal.aborted) throw new NexusError('CANCELLED', 'The conversion was cancelled.');
    const validated = await validateOutput(target, tempFile);
    await moveFileAtomic(tempFile, outputPath, { overwrite });
    return { validated, engineUsed };
  });

  const actualBuiltin = result.engineUsed === 'builtin' && capability.engine !== 'builtin';
  return {
    inputPath,
    outputPath,
    sourceFormat: detection.format,
    extensionFormat: detection.extensionFormat,
    targetFormat: target,
    engine: result.engineUsed,
    quality: actualBuiltin ? qualityFor(detection.format, target, 'builtin') : capability.quality,
    note: actualBuiltin ? noteFor(detection.format, target, 'builtin') : capability.note,
    warnings,
    inputBytes: stat.size,
    outputBytes: result.validated.bytes,
    durationMs: Date.now() - started
  };
}

async function convertBatch({
  files,
  outputDir,
  targetFormat,
  overwrite = false,
  preferExternal = false
}, { signal, onProgress } = {}) {
  if (!Array.isArray(files) || !files.length) throw new NexusError('NO_INPUT', 'Select at least one file.');
  const uniqueFiles = [];
  const seenPaths = new Set();
  for (const file of files) {
    const key = path.resolve(file);
    if (seenPaths.has(key)) continue;
    seenPaths.add(key);
    uniqueFiles.push(file);
  }
  files = uniqueFiles;
  const results = [];
  const total = files.length;
  const baseNameCounts = new Map();
  for (let index = 0; index < total; index += 1) {
    const inputPath = files[index];
    const sourceBase = path.basename(inputPath, path.extname(inputPath));
    const baseKey = sourceBase.toLowerCase();
    const seen = baseNameCounts.get(baseKey) || 0;
    baseNameCounts.set(baseKey, seen + 1);
    const outputBaseName = seen ? `${sourceBase} (${seen})` : sourceBase;
    if (signal && signal.aborted) {
      results.push({ inputPath, status: 'cancelled', error: { code: 'CANCELLED', message: 'Cancelled before processing.' } });
      if (onProgress) onProgress({ type: 'file', index, total, inputPath, status: 'cancelled' });
      continue;
    }
    if (onProgress) onProgress({ type: 'file', index, total, inputPath, status: 'started' });
    try {
      const output = await convertFile({ inputPath, outputDir, targetFormat, overwrite, preferExternal, outputBaseName, signal });
      const result = { inputPath, status: 'success', ...output };
      results.push(result);
      if (onProgress) onProgress({ type: 'file', index, total, inputPath, status: 'success', result });
    } catch (error) {
      const userError = toUserError(error);
      const status = userError.code === 'CANCELLED' ? 'cancelled' : 'error';
      results.push({ inputPath, status, error: userError });
      if (onProgress) onProgress({ type: 'file', index, total, inputPath, status, error: userError });
    }
  }
  const summary = {
    total,
    succeeded: results.filter((result) => result.status === 'success').length,
    failed: results.filter((result) => result.status === 'error').length,
    cancelled: results.filter((result) => result.status === 'cancelled').length
  };
  if (onProgress) onProgress({ type: 'done', total, summary });
  return { results, summary, outputDir };
}

module.exports = { convertFile, convertBatch, unsupportedMessage };
