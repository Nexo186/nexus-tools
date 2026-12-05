'use strict';

const fsp = require('node:fs').promises;
const path = require('node:path');
const { PDFDocument, degrees, rgb, StandardFonts } = require('pdf-lib');
const { NexusError } = require('../utils/errors');
const {
  assertReadableFile,
  resolveOutputPath,
  moveFileAtomic,
  formatBytes,
  fileFingerprint
} = require('../utils/paths');
const { withTempDir } = require('../utils/temp');
const { readPdf } = require('./conversion/readers');
const { getEngine } = require('../dependencies/dependency-check');
const { runProcess } = require('./conversion/external');

const MAX_PREVIEW_BYTES = 30 * 1024 * 1024;

async function loadPdf(filePath, label = path.basename(filePath)) {
  await assertReadableFile(filePath, { maxBytes: 1024 * 1024 * 1024 });
  const bytes = await fsp.readFile(filePath);
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    return { doc, bytes };
  } catch (error) {
    if (/encrypt/i.test(error.message)) {
      throw new NexusError('PDF_ENCRYPTED', `${label} is encrypted or password-protected. NEXUS Tools cannot modify it.`);
    }
    throw new NexusError('INVALID_PDF', `${label} is not a valid PDF: ${error.message}`);
  }
}

function parsePageSelection(input, pageCount, { allowEmpty = false, requireAll = false } = {}) {
  if (pageCount < 1) throw new NexusError('EMPTY_PDF', 'The PDF has no pages.');
  const raw = String(input ?? '').trim();
  if (!raw) {
    if (requireAll) return Array.from({ length: pageCount }, (_, index) => index + 1);
    if (allowEmpty) return [];
    throw new NexusError('INVALID_PAGES', 'Enter page numbers, for example 1-3,5.');
  }
  if (/^all$/i.test(raw)) return Array.from({ length: pageCount }, (_, index) => index + 1);
  const pages = [];
  for (const part of raw.split(',')) {
    const token = part.trim();
    if (!token) continue;
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(token);
    if (!match) throw new NexusError('INVALID_PAGES', `Invalid page selection: "${token}". Use numbers and ranges like 1-3,5.`);
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (start < 1 || end < 1 || start > pageCount || end > pageCount || start > end) {
      throw new NexusError('INVALID_PAGES', `Page range "${token}" is outside this PDF (1-${pageCount}).`);
    }
    for (let page = start; page <= end; page += 1) pages.push(page);
  }
  if (!pages.length) throw new NexusError('INVALID_PAGES', 'No pages were selected.');
  const unique = [...new Set(pages)];
  if (requireAll) {
    if (unique.length !== pageCount) throw new NexusError('INVALID_PAGES', `The order must include every page exactly once (1-${pageCount}).`);
    return unique;
  }
  return unique;
}

function parseReorder(input, pageCount) {
  const raw = String(input || '').trim();
  if (!raw) throw new NexusError('INVALID_PAGES', 'Enter the new page order, for example 3,1,2.');
  const order = raw.split(',').map((part) => Number(part.trim()));
  if (order.some((page) => !Number.isInteger(page) || page < 1 || page > pageCount)) {
    throw new NexusError('INVALID_PAGES', `The page order must use numbers from 1 to ${pageCount}.`);
  }
  if (new Set(order).size !== order.length || order.length !== pageCount) {
    throw new NexusError('INVALID_PAGES', `The page order must include every page exactly once (1-${pageCount}).`);
  }
  return order;
}

function baseName(filePath) {
  return path.basename(filePath, path.extname(filePath));
}

async function inspectPdf(filePath) {
  const { doc, bytes } = await loadPdf(filePath);
  const pages = doc.getPages().map((page, index) => ({
    index: index + 1,
    width: Math.round(page.getWidth() * 100) / 100,
    height: Math.round(page.getHeight() * 100) / 100,
    rotation: page.getRotation().angle
  }));
  const result = {
    path: filePath,
    fileName: path.basename(filePath),
    fileSize: bytes.length,
    pageCount: pages.length,
    pages,
    title: doc.getTitle() || null,
    author: doc.getAuthor() || null,
    encrypted: false
  };
  if (bytes.length <= MAX_PREVIEW_BYTES) {
    result.previewBase64 = bytes.toString('base64');
    result.previewMime = 'application/pdf';
  }
  return result;
}

async function copyPagesInto(target, source, pageNumbers) {
  const pages = source.getPages();
  const copied = await target.copyPages(source, pageNumbers.map((number) => number - 1));
  for (const page of copied) target.addPage(page);
}

function safeWatermarkColor(hex) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex || '#6b7280'));
  if (!match) return rgb(0.4, 0.45, 0.5);
  const value = parseInt(match[1], 16);
  return rgb(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
}

async function extractText(filePath) {
  await assertReadableFile(filePath, { maxBytes: 1024 * 1024 * 1024 });
  const pdftotext = getEngine('pdftotext');
  if (pdftotext && pdftotext.available) {
    try {
      const result = await runProcess(pdftotext.location || 'pdftotext', ['-layout', filePath, '-'], { timeoutMs: 120000 });
      const text = result.stdout.replace(/\r\n?/g, '\n').trim();
      if (text) return { text, engine: 'pdftotext', warnings: [] };
    } catch {
      // Fall through to the built-in extractor.
    }
  }
  const bytes = await fsp.readFile(filePath);
  const warnings = [];
  const result = await readPdf(bytes, warnings);
  return { text: result.text.trim(), engine: 'builtin', warnings };
}

/**
 * Run a PDF Workshop operation. Every output is written to a new file; input
 * PDFs are never modified.
 */
async function runPdfOperation({
  inputs,
  outputDir,
  operation,
  options = {},
  overwrite = false
}) {
  if (!Array.isArray(inputs) || !inputs.length) throw new NexusError('NO_INPUT', 'Select at least one PDF file.');
  for (const input of inputs) await assertReadableFile(input, { maxBytes: 1024 * 1024 * 1024 });
  const inputFingerprints = await Promise.all(inputs.map((input) => fileFingerprint(input)));
  const started = Date.now();
  const warnings = [];

  const result = await withTempDir(async (tempDir) => {
    const outputs = [];
    const planned = [];
    const first = inputs[0];

    const addOutput = async (doc, name, extra = {}) => {
      const tempFile = path.join(tempDir, `${name}.pdf`);
      const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false });
      await fsp.writeFile(tempFile, bytes);
      const check = await PDFDocument.load(bytes, { updateMetadata: false });
      if (!check.getPageCount()) throw new NexusError('INVALID_OUTPUT', 'The generated PDF has no pages.');
      planned.push({ tempFile, name, pageCount: check.getPageCount(), bytes: bytes.length, ...extra });
    };

    switch (operation) {
      case 'merge': {
        if (inputs.length < 2) throw new NexusError('INVALID_OPERATION', 'Select at least two PDFs to merge.');
        const merged = await PDFDocument.create();
        for (const input of inputs) {
          const { doc } = await loadPdf(input);
          await copyPagesInto(merged, doc, doc.getPages().map((_, index) => index + 1));
        }
        merged.setCreator('NEXUS Tools');
        await addOutput(merged, options.outputName || `${baseName(first)}-merged`);
        break;
      }
      case 'split': {
        const { doc } = await loadPdf(first);
        const pageCount = doc.getPageCount();
        const ranges = String(options.ranges || '').trim();
        if (ranges) {
          const groups = ranges.split(',').map((part) => part.trim()).filter(Boolean);
          let groupIndex = 0;
          for (const group of groups) {
            groupIndex += 1;
            const pages = parsePageSelection(group, pageCount);
            const out = await PDFDocument.create();
            await copyPagesInto(out, doc, pages);
            if (pages.length === 1) await addOutput(out, `${baseName(first)}-page-${String(pages[0]).padStart(3, '0')}`);
            else await addOutput(out, `${baseName(first)}-pages-${pages[0]}-${pages[pages.length - 1]}`);
          }
          if (!groupIndex) throw new NexusError('INVALID_PAGES', 'No page ranges were provided.');
        } else {
          for (let page = 1; page <= pageCount; page += 1) {
            const out = await PDFDocument.create();
            await copyPagesInto(out, doc, [page]);
            await addOutput(out, `${baseName(first)}-page-${String(page).padStart(3, '0')}`);
          }
        }
        break;
      }
      case 'extract': {
        const { doc } = await loadPdf(first);
        const pages = parsePageSelection(options.pages, doc.getPageCount());
        const out = await PDFDocument.create();
        await copyPagesInto(out, doc, pages);
        await addOutput(out, `${baseName(first)}-extracted`);
        break;
      }
      case 'rotate': {
        const { doc } = await loadPdf(first);
        const pages = parsePageSelection(options.pages, doc.getPageCount(), { allowEmpty: true });
        const selected = pages.length ? pages : doc.getPages().map((_, index) => index + 1);
        const angle = Number(options.angle);
        if (![90, 180, 270].includes(angle)) throw new NexusError('INVALID_ANGLE', 'Choose a rotation of 90, 180 or 270 degrees.');
        for (const pageNumber of selected) {
          const page = doc.getPage(pageNumber - 1);
          page.setRotation(degrees((page.getRotation().angle + angle) % 360));
        }
        await addOutput(doc, `${baseName(first)}-rotated`);
        break;
      }
      case 'reorder': {
        const { doc } = await loadPdf(first);
        const order = parseReorder(options.order, doc.getPageCount());
        const out = await PDFDocument.create();
        await copyPagesInto(out, doc, order);
        await addOutput(out, `${baseName(first)}-reordered`);
        break;
      }
      case 'delete': {
        const { doc } = await loadPdf(first);
        const pageCount = doc.getPageCount();
        const toDelete = new Set(parsePageSelection(options.pages, pageCount));
        const remaining = Array.from({ length: pageCount }, (_, index) => index + 1).filter((page) => !toDelete.has(page));
        if (!remaining.length) throw new NexusError('INVALID_PAGES', 'You cannot delete every page.');
        const out = await PDFDocument.create();
        await copyPagesInto(out, doc, remaining);
        await addOutput(out, `${baseName(first)}-deleted`);
        break;
      }
      case 'compress': {
        const { doc, bytes } = await loadPdf(first);
        if (options.removeMetadata) {
          doc.setTitle('');
          doc.setAuthor('');
          doc.setSubject('');
          doc.setKeywords([]);
          doc.setProducer('NEXUS Tools');
          doc.setCreator('NEXUS Tools');
        }
        await addOutput(doc, `${baseName(first)}-compressed`, { originalBytes: bytes.length });
        break;
      }
      case 'watermark': {
        const text = String(options.text || '').trim();
        if (!text) throw new NexusError('INVALID_WATERMARK', 'Enter watermark text.');
        if (text.length > 200) throw new NexusError('INVALID_WATERMARK', 'Watermark text is limited to 200 characters.');
        const { doc } = await loadPdf(first);
        const font = await doc.embedFont(StandardFonts.Helvetica);
        const size = Math.max(8, Math.min(200, Number(options.fontSize) || 48));
        const opacity = Math.max(0.05, Math.min(1, Number(options.opacity) || 0.25));
        const angle = Number(options.angle ?? 45);
        const color = safeWatermarkColor(options.color);
        try {
          for (const page of doc.getPages()) {
            const { width, height } = page.getSize();
            const textWidth = font.widthOfTextAtSize(text, size);
            const x = Math.max(12, (width - textWidth * Math.cos((angle * Math.PI) / 180)) / 2);
            const y = height / 2;
            page.drawText(text, { x, y, size, font, color, opacity, rotate: degrees(angle) });
          }
        } catch {
          throw new NexusError('INVALID_WATERMARK', 'The watermark contains characters the built-in PDF font cannot render. Use Latin text.');
        }
        await addOutput(doc, `${baseName(first)}-watermarked`);
        break;
      }
      case 'extract-text': {
        const extracted = await extractText(first);
        warnings.push(...extracted.warnings);
        if (!extracted.text) {
          throw new NexusError('NO_TEXT', 'No selectable text was found. This PDF may contain scanned images only.');
        }
        const textPath = path.join(tempDir, `${baseName(first)}.txt`);
        await fsp.writeFile(textPath, `${extracted.text}\n`, 'utf8');
        planned.push({
          tempFile: textPath,
          name: `${baseName(first)}`,
          extension: 'txt',
          bytes: Buffer.byteLength(extracted.text),
          engine: extracted.engine,
          text: extracted.text.slice(0, 2 * 1024 * 1024)
        });
        break;
      }
      default:
        throw new NexusError('INVALID_OPERATION', `Unknown PDF operation: ${operation}`);
    }

    const usedBaseNames = new Set();
    for (const item of planned) {
      let baseName = item.name;
      let suffix = 1;
      while (usedBaseNames.has(baseName.toLowerCase())) {
        suffix += 1;
        baseName = `${item.name}-${suffix}`;
      }
      usedBaseNames.add(baseName.toLowerCase());
      const extension = item.extension || 'pdf';
      const outputPath = await resolveOutputPath({
        outputDir,
        baseName,
        extension,
        overwrite,
        conflictMode: overwrite ? 'overwrite' : 'rename',
        protectedPaths: inputs
      });
      outputs.push({ ...item, outputPath });
    }
    for (const item of outputs) {
      await moveFileAtomic(item.tempFile, item.outputPath, { overwrite });
    }
    return outputs;
  });

  const after = await Promise.all(inputs.map((input) => fileFingerprint(input)));
  const unchanged = inputFingerprints.every((fingerprint, index) => fingerprint.size === after[index].size && fingerprint.mtimeMs === after[index].mtimeMs);
  if (!unchanged) warnings.push('An input file changed while processing. Check that no other program modified it.');

  return {
    operation,
    outputs: result.map((item) => ({
      outputPath: item.outputPath,
      pageCount: item.pageCount || null,
      bytes: item.bytes,
      originalBytes: item.originalBytes || null,
      text: item.text || null,
      engine: item.engine || 'pdf-lib'
    })),
    warnings,
    durationMs: Date.now() - started,
    summary: result.length === 1
      ? `Created ${path.basename(result[0].outputPath)} (${formatBytes(result[0].bytes)}).`
      : `Created ${result.length} output files.`
  };
}

module.exports = {
  inspectPdf,
  runPdfOperation,
  parsePageSelection,
  parseReorder,
  extractText
};
