'use strict';

const path = require('node:path');
const JSZip = require('jszip');
const { NexusError } = require('../../utils/errors');

const DOCUMENT_FORMATS = Object.freeze({
  txt: { id: 'txt', label: 'Plain text', extension: 'txt', mime: 'text/plain', family: 'text' },
  md: { id: 'md', label: 'Markdown', extension: 'md', mime: 'text/markdown', family: 'text' },
  html: { id: 'html', label: 'HTML', extension: 'html', mime: 'text/html', family: 'text' },
  docx: { id: 'docx', label: 'Word document', extension: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', family: 'office' },
  pdf: { id: 'pdf', label: 'PDF', extension: 'pdf', mime: 'application/pdf', family: 'pdf' },
  rtf: { id: 'rtf', label: 'Rich Text', extension: 'rtf', mime: 'application/rtf', family: 'text' },
  odt: { id: 'odt', label: 'OpenDocument Text', extension: 'odt', mime: 'application/vnd.oasis.opendocument.text', family: 'office' },
  csv: { id: 'csv', label: 'CSV', extension: 'csv', mime: 'text/csv', family: 'data' },
  json: { id: 'json', label: 'JSON', extension: 'json', mime: 'application/json', family: 'data' }
});

const ALIASES = Object.freeze({
  htm: 'html',
  xhtml: 'html',
  markdown: 'md',
  mdown: 'md',
  text: 'txt',
  log: 'txt'
});

const BINARY_FORMATS = new Set(['pdf', 'docx', 'odt']);
const ZIP_FORMATS = new Set(['docx', 'odt']);

function normalizeFormat(value) {
  if (!value) return null;
  const raw = String(value).toLowerCase().replace(/^\./, '');
  const id = ALIASES[raw] || raw;
  return DOCUMENT_FORMATS[id] ? id : null;
}

function formatFromExtension(filePath) {
  return normalizeFormat(path.extname(filePath));
}

function decodeText(buffer) {
  let data = buffer;
  if (data.length >= 3 && data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) data = data.subarray(3);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return null;
  }
}

async function detectFormat(filePath, buffer) {
  const extensionFormat = formatFromExtension(filePath);
  const head = buffer.subarray(0, Math.min(buffer.length, 4096));

  if (head.subarray(0, 5).toString('latin1') === '%PDF-') {
    return result('pdf', extensionFormat, 'magic');
  }

  if (head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05 || head[2] === 0x07)) {
    let zip;
    try {
      zip = await JSZip.loadAsync(buffer);
    } catch {
      throw new NexusError(
        'CORRUPTED_ARCHIVE',
        'The file looks like a ZIP-based document (DOCX/ODT) but its archive is corrupted.'
      );
    }
    if (zip.file('word/document.xml')) return result('docx', extensionFormat, 'archive');
    const mimetypeFile = zip.file('mimetype');
    const mimetype = mimetypeFile ? (await mimetypeFile.async('string')).trim() : '';
    if (mimetype === 'application/vnd.oasis.opendocument.text' || (zip.file('content.xml') && mimetype.includes('opendocument.text'))) {
      return result('odt', extensionFormat, 'archive');
    }
    throw new NexusError('UNSUPPORTED_FORMAT', 'This ZIP archive is not a supported DOCX or ODT document.');
  }

  if (head.toString('latin1').trimStart().startsWith('{\\rtf')) {
    return result('rtf', extensionFormat, 'magic');
  }

  const text = decodeText(buffer);
  if (text === null) {
    throw new NexusError(
      'UNSUPPORTED_FORMAT',
      extensionFormat
        ? `The file does not contain valid ${DOCUMENT_FORMATS[extensionFormat].label} data.`
        : 'This file is binary and its format is not supported.'
    );
  }

  const trimmed = text.trimStart().slice(0, 2048).toLowerCase();
  if (trimmed.startsWith('<!doctype html') || trimmed.startsWith('<html') || /<html[\s>]/.test(trimmed)) {
    return result('html', extensionFormat, 'content');
  }

  if (extensionFormat && ['txt', 'md', 'csv', 'json', 'html', 'rtf'].includes(extensionFormat)) {
    return result(extensionFormat, extensionFormat, 'extension', 0.7);
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      JSON.parse(text);
      return result('json', extensionFormat, 'content');
    } catch {
      // Not valid JSON, keep looking.
    }
  }
  if (/^#{1,6}\s/m.test(text) || /^[-*]\s+\S/m.test(text) || /\[[^\]]+\]\([^)]+\)/.test(text)) {
    return result('md', extensionFormat, 'content', 0.5);
  }
  return result('txt', extensionFormat, 'fallback', 0.4);
}

function result(format, extensionFormat, confidenceSource, confidence = 1) {
  return {
    format,
    extensionFormat,
    mismatch: Boolean(extensionFormat && extensionFormat !== format),
    confidence,
    confidenceSource
  };
}

function assertExtensionMatchesDetection(detection, filePath) {
  if (!detection.extensionFormat) return;
  if (!BINARY_FORMATS.has(detection.extensionFormat)) return;
  if (detection.extensionFormat !== detection.format) {
    throw new NexusError(
      'FORMAT_MISMATCH',
      `${path.basename(filePath)} has a .${detection.extensionFormat} extension but its contents are ${DOCUMENT_FORMATS[detection.format].label}.`
    );
  }
}

function isZipFormat(format) {
  return ZIP_FORMATS.has(format);
}

module.exports = {
  DOCUMENT_FORMATS,
  BINARY_FORMATS,
  normalizeFormat,
  formatFromExtension,
  detectFormat,
  assertExtensionMatchesDetection,
  decodeText,
  isZipFormat
};
