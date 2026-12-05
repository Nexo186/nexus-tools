'use strict';

const fsp = require('node:fs').promises;
const path = require('node:path');
const sharp = require('sharp');
const { NexusError, toUserError } = require('../utils/errors');
const { assertReadableFile, resolveOutputPath, moveFileAtomic, formatBytes } = require('../utils/paths');
const { withTempDir } = require('../utils/temp');
const { decodeBmp, encodeBmp } = require('./images/bmp');

const OUTPUT_FORMATS = {
  png: { id: 'png', extension: 'png', label: 'PNG' },
  jpeg: { id: 'jpeg', extension: 'jpg', label: 'JPEG' },
  jpg: { id: 'jpeg', extension: 'jpg', label: 'JPEG' },
  webp: { id: 'webp', extension: 'webp', label: 'WebP' },
  bmp: { id: 'bmp', extension: 'bmp', label: 'BMP' }
};

const SUPPORTED_SOURCE = new Set(['png', 'jpeg', 'jpg', 'webp', 'bmp', 'tiff', 'gif', 'avif', 'heif', 'svg']);

function normalizeOutputFormat(value, fallback = 'png') {
  const key = String(value || fallback).toLowerCase().replace(/^\./, '');
  const format = OUTPUT_FORMATS[key];
  if (!format) throw new NexusError('UNSUPPORTED_FORMAT', `Unsupported image output format: ${value}. Use PNG, JPEG, WebP or BMP.`);
  return format;
}

async function loadImage(filePath) {
  const stat = await assertReadableFile(filePath, { maxBytes: 512 * 1024 * 1024 });
  const buffer = await fsp.readFile(filePath);
  if (buffer.length >= 2 && buffer.toString('ascii', 0, 2) === 'BM') {
    let decoded;
    try {
      decoded = decodeBmp(buffer);
    } catch (error) {
      throw new NexusError('INVALID_IMAGE', `The BMP image could not be read: ${error.message}`);
    }
    return {
      filePath,
      buffer: null,
      bmp: decoded,
      metadata: { format: 'bmp', width: decoded.width, height: decoded.height, channels: 4, hasAlpha: true },
      inputBytes: stat.size
    };
  }
  try {
    const image = sharp(buffer, { limitInputPixels: 100_000_000, failOn: 'error' });
    const metadata = await image.metadata();
    if (!metadata.format || !metadata.width || !metadata.height) throw new Error('missing image metadata');
    if (!SUPPORTED_SOURCE.has(metadata.format)) throw new Error(`unsupported input format ${metadata.format}`);
    return { filePath, buffer, bmp: null, metadata, inputBytes: stat.size };
  } catch (error) {
    throw new NexusError('INVALID_IMAGE', `The image could not be read: ${error.message.split('\n')[0]}`);
  }
}

function createPipeline(loaded) {
  let image;
  if (loaded.bmp) {
    image = sharp(loaded.bmp.data, {
      raw: { width: loaded.bmp.width, height: loaded.bmp.height, channels: 4 },
      limitInputPixels: 100_000_000
    });
  } else {
    image = sharp(loaded.buffer, { limitInputPixels: 100_000_000, failOn: 'error' });
  }
  return image.autoOrient();
}

function sourceFormat(loaded) {
  const format = loaded.metadata.format === 'jpg' ? 'jpeg' : loaded.metadata.format;
  return OUTPUT_FORMATS[format] ? OUTPUT_FORMATS[format].id : 'png';
}

function qualityOptions(format, quality) {
  const q = Math.max(1, Math.min(100, Math.round(Number(quality) || 82)));
  if (format === 'jpeg') return { quality: q, progressive: true, mozjpeg: true };
  if (format === 'webp') return { quality: q, effort: 4 };
  if (format === 'png') return { compressionLevel: Math.max(0, Math.min(9, Math.round(((100 - q) / 100) * 9))) };
  return {};
}

async function writeImage(pipeline, targetFormat, outputPath, options = {}) {
  const format = normalizeOutputFormat(targetFormat);
  if (format.id === 'bmp') {
    const { data, info } = await pipeline.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const bmp = encodeBmp({ data, width: info.width, height: info.height, channels: info.channels });
    await fsp.writeFile(outputPath, bmp);
    return { width: info.width, height: info.height };
  }
  const pipelineOptions = qualityOptions(format.id, options.quality);
  let output = pipeline.toFormat(format.id, pipelineOptions);
  if (options.keepMetadata) output = output.withMetadata();
  const info = await output.toFile(outputPath);
  return { width: info.width, height: info.height, format: info.format };
}

function displayDimensions(metadata) {
  const swap = [5, 6, 7, 8].includes(Number(metadata.orientation));
  return swap ? { width: metadata.height, height: metadata.width } : { width: metadata.width, height: metadata.height };
}

function operationSuffix(operation) {
  return {
    convert: '',
    resize: '-resized',
    compress: '-compressed',
    rotate: '-rotated',
    crop: '-cropped'
  }[operation] || '';
}

function validateImageOptions(operation, options, metadata) {
  if (operation === 'resize') {
    const width = options.width ? Number(options.width) : null;
    const height = options.height ? Number(options.height) : null;
    if ((!width || width < 1) && (!height || height < 1)) {
      throw new NexusError('INVALID_OPTIONS', 'Enter a width, a height, or both for resizing.');
    }
    if ((width && width > 30000) || (height && height > 30000)) throw new NexusError('INVALID_OPTIONS', 'The requested size is too large.');
    return { width: width || null, height: height || null };
  }
  if (operation === 'crop') {
    const left = Number(options.left) || 0;
    const top = Number(options.top) || 0;
    const width = Number(options.width);
    const height = Number(options.height);
    if (!Number.isInteger(left) || !Number.isInteger(top) || left < 0 || top < 0) {
      throw new NexusError('INVALID_OPTIONS', 'Crop position must be zero or a positive whole number.');
    }
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
      throw new NexusError('INVALID_OPTIONS', 'Crop width and height must be positive whole numbers.');
    }
    const dimensions = displayDimensions(metadata);
    if (left + width > dimensions.width || top + height > dimensions.height) {
      throw new NexusError(
        'INVALID_OPTIONS',
        `The crop area is outside the image (${dimensions.width} \u00d7 ${dimensions.height} px).`
      );
    }
    return { left, top, width, height };
  }
  if (operation === 'rotate') {
    const angle = Number(options.angle);
    if (!Number.isFinite(angle)) throw new NexusError('INVALID_OPTIONS', 'Enter a rotation angle.');
    return { angle: ((angle % 360) + 360) % 360 };
  }
  return {};
}

async function processImage({
  inputPath,
  outputDir,
  operation,
  options = {},
  overwrite = false,
  keepMetadata = false,
  signal
}) {
  if (signal && signal.aborted) throw new NexusError('CANCELLED', 'The image operation was cancelled.');
  const loaded = await loadImage(inputPath);
  const metadata = loaded.metadata;
  const validatedOptions = validateImageOptions(operation, options, metadata);
  const source = sourceFormat(loaded);
  const targetFormat = options.outputFormat ? normalizeOutputFormat(options.outputFormat) : normalizeOutputFormat(source);
  if (operation === 'convert' && !options.outputFormat) {
    throw new NexusError('INVALID_OPTIONS', 'Choose an output format for conversion.');
  }
  const suffix = operationSuffix(operation);
  const outputPath = await resolveOutputPath({
    outputDir,
    baseName: `${path.basename(inputPath, path.extname(inputPath))}${suffix}`,
    extension: targetFormat.extension,
    overwrite,
    conflictMode: overwrite ? 'overwrite' : 'rename',
    protectedPaths: [inputPath]
  });

  const started = Date.now();
  const result = await withTempDir(async (tempDir) => {
    const tempFile = path.join(tempDir, `output.${targetFormat.extension}`);
    let pipeline = createPipeline(loaded);
    if (operation === 'resize') {
      pipeline = pipeline.resize({
        width: validatedOptions.width || undefined,
        height: validatedOptions.height || undefined,
        fit: ['inside', 'cover', 'fill', 'contain', 'outside'].includes(options.fit) ? options.fit : 'inside',
        withoutEnlargement: Boolean(options.withoutEnlargement)
      });
    } else if (operation === 'crop') {
      pipeline = pipeline.extract({
        left: validatedOptions.left,
        top: validatedOptions.top,
        width: validatedOptions.width,
        height: validatedOptions.height
      });
    } else if (operation === 'rotate') {
      const background = options.background || (targetFormat.id === 'jpeg' ? '#ffffff' : '#00000000');
      pipeline = pipeline.rotate(validatedOptions.angle, { background });
    }
    const info = await writeImage(pipeline, targetFormat.id, tempFile, {
      quality: options.quality,
      keepMetadata
    });

    // Validate by re-reading the produced file.
    if (targetFormat.id === 'bmp') {
      decodeBmp(await fsp.readFile(tempFile));
    } else {
      const check = await sharp(await fsp.readFile(tempFile)).metadata();
      if (!check.width || !check.height) throw new NexusError('INVALID_OUTPUT', 'The generated image could not be verified.');
    }
    const outStat = await fsp.stat(tempFile);
    await moveFileAtomic(tempFile, outputPath, { overwrite });
    return { info, outputBytes: outStat.size };
  });

  const inputDimensions = displayDimensions(metadata);
  return {
    inputPath,
    outputPath,
    operation,
    sourceFormat: metadata.format,
    targetFormat: targetFormat.id,
    inputBytes: loaded.inputBytes,
    outputBytes: result.outputBytes,
    inputWidth: inputDimensions.width,
    inputHeight: inputDimensions.height,
    outputWidth: result.info.width,
    outputHeight: result.info.height,
    durationMs: Date.now() - started
  };
}

async function runImageBatch({
  files,
  outputDir,
  operation,
  options = {},
  overwrite = false,
  keepMetadata = false
}, { signal, onProgress } = {}) {
  if (!Array.isArray(files) || !files.length) throw new NexusError('NO_INPUT', 'Select at least one image.');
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
  for (let index = 0; index < total; index += 1) {
    const inputPath = files[index];
    if (signal && signal.aborted) {
      results.push({ inputPath, status: 'cancelled', error: { code: 'CANCELLED', message: 'Cancelled before processing.' } });
      if (onProgress) onProgress({ type: 'file', index, total, inputPath, status: 'cancelled' });
      continue;
    }
    if (onProgress) onProgress({ type: 'file', index, total, inputPath, status: 'started' });
    try {
      const result = await processImage({ inputPath, outputDir, operation, options, overwrite, keepMetadata, signal });
      results.push({ inputPath, status: 'success', ...result });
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
    cancelled: results.filter((result) => result.status === 'cancelled').length,
    totalInputBytes: results.filter((r) => r.status === 'success').reduce((sum, r) => sum + r.inputBytes, 0),
    totalOutputBytes: results.filter((r) => r.status === 'success').reduce((sum, r) => sum + r.outputBytes, 0)
  };
  if (onProgress) onProgress({ type: 'done', total, summary });
  return { results, summary, outputDir, sizes: { input: formatBytes(summary.totalInputBytes), output: formatBytes(summary.totalOutputBytes) } };
}

module.exports = {
  OUTPUT_FORMATS,
  runImageBatch,
  processImage,
  normalizeOutputFormat,
  loadImage,
  validateImageOptions
};
