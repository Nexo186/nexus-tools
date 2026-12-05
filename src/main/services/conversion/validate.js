'use strict';

const fsp = require('node:fs').promises;
const JSZip = require('jszip');
const { PDFDocument } = require('pdf-lib');
const { NexusError } = require('../../utils/errors');

async function validateText(path) {
  const text = await fsp.readFile(path, 'utf8');
  if (!text.trim()) throw new NexusError('INVALID_OUTPUT', 'The generated text file is empty.');
  return { bytes: Buffer.byteLength(text) };
}

async function validateJson(path) {
  const text = await fsp.readFile(path, 'utf8');
  JSON.parse(text);
  return { bytes: Buffer.byteLength(text) };
}

async function validateZipDocument(path, requiredEntry, label) {
  const buffer = await fsp.readFile(path);
  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new NexusError('INVALID_OUTPUT', `The generated ${label} is not a valid ZIP archive.`);
  }
  if (!zip.file(requiredEntry)) {
    throw new NexusError('INVALID_OUTPUT', `The generated ${label} is missing ${requiredEntry}.`);
  }
  return { bytes: buffer.length };
}

async function validateOutput(format, filePath) {
  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    throw new NexusError('INVALID_OUTPUT', 'The conversion did not produce an output file.');
  }
  if (!stat.isFile() || stat.size === 0) throw new NexusError('INVALID_OUTPUT', 'The generated output file is empty.');

  switch (format) {
    case 'txt':
    case 'md':
    case 'html':
    case 'rtf':
      await validateText(filePath);
      break;
    case 'csv': {
      const text = await fsp.readFile(filePath, 'utf8');
      if (!text.trim()) throw new NexusError('INVALID_OUTPUT', 'The generated CSV file is empty.');
      break;
    }
    case 'json':
      await validateJson(filePath);
      break;
    case 'docx':
      await validateZipDocument(filePath, 'word/document.xml', 'DOCX');
      break;
    case 'odt':
      await validateZipDocument(filePath, 'content.xml', 'ODT');
      break;
    case 'pdf': {
      const buffer = await fsp.readFile(filePath);
      try {
        const pdf = await PDFDocument.load(buffer, { updateMetadata: false });
        if (pdf.getPageCount() < 1) throw new Error('no pages');
      } catch {
        throw new NexusError('INVALID_OUTPUT', 'The generated PDF could not be opened.');
      }
      break;
    }
    default:
      throw new NexusError('UNSUPPORTED_FORMAT', `Cannot validate ${format} output.`);
  }
  return { bytes: stat.size };
}

module.exports = { validateOutput };
