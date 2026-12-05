'use strict';

const JSZip = require('jszip');
const mammoth = require('mammoth');
const MarkdownIt = require('markdown-it');
const { XMLParser } = require('fast-xml-parser');
const { NexusError } = require('../../utils/errors');
const { decodeText } = require('./formats');
const { escapeHtml, htmlDocument, normalizeDocument, toPlainText } = require('./document-model');
const { parseCsv, rowsToHtmlTable, rowsToObjects } = require('./csv');
const { parseRtf } = require('./rtf');

const markdown = new MarkdownIt({ html: false, linkify: true, breaks: false });

function titleFromPath(filePath) {
  const name = String(filePath || '').split(/[\\/]/).pop() || 'Document';
  return name.replace(/\.[^.]+$/, '');
}

function jsonErrorDetails(text, error) {
  const message = error && error.message ? error.message : 'Invalid JSON';
  const positionMatch = /position\s+(\d+)/i.exec(message);
  const position = positionMatch ? Number(positionMatch[1]) : null;
  let line = null;
  let column = null;
  if (position !== null) {
    const before = text.slice(0, position);
    line = before.split('\n').length;
    column = position - before.lastIndexOf('\n');
  }
  return { message, position, line, column };
}

function sanitizeHtml(html) {
  return String(html || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<(iframe|object|embed|form|base|meta http-equiv="refresh")[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '');
}

async function readPdf(buffer, warnings) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    useWorkerFetch: false,
    disableFontFace: true,
    verbosity: 0
  });
  let pdf;
  try {
    pdf = await loadingTask.promise;
    const pages = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      let pageText = '';
      for (const item of content.items) {
        if (typeof item.str !== 'string') continue;
        pageText += item.str;
        if (item.hasEOL) pageText += '\n';
        else if (item.str && !/\s$/.test(item.str)) pageText += ' ';
      }
      pages.push(pageText.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').trim());
      page.cleanup();
    }
    const metadata = await pdf.getMetadata().catch(() => null);
    const title = metadata && metadata.info && metadata.info.Title ? String(metadata.info.Title) : null;
    const text = pages.map((page) => page.trim()).filter(Boolean).join('\n\n');
    if (!text) warnings.push('No selectable text was found. The PDF may be scanned images.');
    return {
      text,
      title,
      pageCount: pdf.numPages,
      pages,
      html: pages.map((page, index) => `<h2>Page ${index + 1}</h2><p>${escapeHtml(page).replace(/\n/g, '<br>')}</p>`).join('\n')
    };
  } catch (error) {
    if (error && (error.name === 'PasswordException' || /password/i.test(error.message || ''))) {
      throw new NexusError('PDF_ENCRYPTED', 'The PDF is password-protected. NEXUS Tools cannot read encrypted PDFs.');
    }
    throw new NexusError('INVALID_PDF', `The PDF could not be read: ${error.message || 'invalid file'}`);
  } finally {
    if (pdf) await pdf.destroy().catch(() => {});
    else await loadingTask.destroy().catch(() => {});
  }
}

function odtNodesToBlocks(nodes, blocks = [], state = { paragraph: null, heading: null }) {
  if (!Array.isArray(nodes)) return blocks;
  const appendText = (value) => {
    if (!value) return;
    if (state.paragraph) state.paragraph.text += value;
    else {
      const block = { type: 'p', text: value };
      blocks.push(block);
    }
  };

  for (const node of nodes) {
    if (!node || typeof node !== 'object') continue;
    if (Object.prototype.hasOwnProperty.call(node, '#text')) {
      appendText(String(node['#text']));
      continue;
    }
    const keys = Object.keys(node).filter((key) => key !== ':@');
    for (const key of keys) {
      const children = node[key];
      if (key === 'p' || key === 'h') {
        const block = { type: key === 'h' ? 'h1' : 'p', text: '' };
        if (key === 'h') {
          const attrs = node[':@'] || {};
          const level = Number(attrs['@_outline-level'] || attrs['@_level'] || 1);
          block.type = `h${Math.max(1, Math.min(6, level || 1))}`;
        }
        const previous = state.paragraph;
        state.paragraph = block;
        odtNodesToBlocks(children, blocks, state);
        state.paragraph = previous;
        if (block.text.trim()) blocks.push({ ...block, text: block.text.replace(/\s+/g, ' ').trim() });
        continue;
      }
      if (key === 'line-break') {
        appendText('\n');
        continue;
      }
      if (key === 'tab') {
        appendText('\t');
        continue;
      }
      if (key === 's') {
        const attrs = node[':@'] || {};
        const count = Math.max(1, Number(attrs['@_text:c'] || attrs['@_c'] || 1));
        appendText(' '.repeat(count));
        continue;
      }
      if (['note', 'annotation', 'tracked-changes', 'binary-data'].includes(key)) continue;
      odtNodesToBlocks(children, blocks, state);
    }
  }
  return blocks;
}

async function readOdt(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const mimetypeFile = zip.file('mimetype');
  const mimetype = mimetypeFile ? (await mimetypeFile.async('string')).trim() : '';
  if (mimetype && !mimetype.includes('opendocument.text')) {
    throw new NexusError('INVALID_ODT', 'This OpenDocument file is not a text document.');
  }
  const contentFile = zip.file('content.xml');
  if (!contentFile) throw new NexusError('INVALID_ODT', 'The ODT file is missing content.xml.');
  const content = await contentFile.async('string');
  const parser = new XMLParser({
    ignoreAttributes: false,
    preserveOrder: true,
    removeNSPrefix: true,
    textNodeName: '#text'
  });
  let parsed;
  try {
    parsed = parser.parse(content);
  } catch {
    throw new NexusError('INVALID_ODT', 'The ODT content is not valid XML.');
  }
  const blocks = odtNodesToBlocks(parsed).filter((block) => block.text && block.text.trim());
  const text = blocks
    .map((block) => block.text)
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const html = blocks
    .map((block) => {
      const tag = /^h[1-6]$/.test(block.type) ? block.type : 'p';
      return `<${tag}>${escapeHtml(block.text).replace(/\n/g, '<br>')}</${tag}>`;
    })
    .join('\n');
  return { text, html, title: null };
}

function documentTextToHtml(text) {
  return String(text || '')
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('\n');
}

/**
 * Read a supported document into a common model. The caller is responsible
 * for having validated the path and detected the format from file contents.
 */
async function readDocument(filePath, { format, buffer }) {
  const warnings = [];
  const base = { sourceFormat: format, title: titleFromPath(filePath), warnings };
  switch (format) {
    case 'txt': {
      const text = decodeText(buffer);
      if (text === null) throw new NexusError('INVALID_TEXT', 'The text file is not valid UTF-8.');
      return normalizeDocument({ ...base, text, html: documentTextToHtml(text) });
    }
    case 'md': {
      const source = decodeText(buffer);
      if (source === null) throw new NexusError('INVALID_TEXT', 'The Markdown file is not valid UTF-8.');
      const html = markdown.render(source);
      return normalizeDocument({ ...base, text: toPlainText(html), html });
    }
    case 'html': {
      const source = decodeText(buffer);
      if (source === null) throw new NexusError('INVALID_TEXT', 'The HTML file is not valid UTF-8.');
      const html = sanitizeHtml(source);
      return normalizeDocument({ ...base, text: toPlainText(html), html });
    }
    case 'rtf': {
      const text = parseRtf(buffer);
      return normalizeDocument({ ...base, text, html: documentTextToHtml(text) });
    }
    case 'docx': {
      let result;
      try {
        result = await mammoth.convertToHtml({ buffer });
      } catch (error) {
        throw new NexusError('INVALID_DOCX', `The Word document could not be read: ${error.message}`);
      }
      for (const message of result.messages || []) {
        if (message.type === 'warning') warnings.push(message.message);
      }
      return normalizeDocument({ ...base, text: toPlainText(result.value), html: result.value });
    }
    case 'odt': {
      const result = await readOdt(buffer);
      return normalizeDocument({ ...base, ...result, title: result.title || base.title });
    }
    case 'pdf': {
      const result = await readPdf(buffer, warnings);
      return normalizeDocument({
        ...base,
        text: result.text,
        html: result.html,
        title: result.title || base.title,
        meta: { pageCount: result.pageCount }
      });
    }
    case 'csv': {
      const source = decodeText(buffer);
      if (source === null) throw new NexusError('INVALID_TEXT', 'The CSV file is not valid UTF-8.');
      const { rows, delimiter } = parseCsv(source);
      if (!rows.length) throw new NexusError('EMPTY_CSV', 'The CSV file has no data rows.');
      const { headers, objects } = rowsToObjects(rows);
      const text = rows.map((row) => row.join('\t')).join('\n');
      return normalizeDocument({
        ...base,
        text,
        html: rowsToHtmlTable(rows),
        csvRows: rows,
        csvHeaders: headers,
        jsonValue: objects,
        meta: { delimiter, rowCount: rows.length - 1 }
      });
    }
    case 'json': {
      const source = decodeText(buffer);
      if (source === null) throw new NexusError('INVALID_TEXT', 'The JSON file is not valid UTF-8.');
      let value;
      try {
        value = JSON.parse(source);
      } catch (error) {
        let details = jsonErrorDetails(source, error);
        try {
          const { parseJsonDetailed } = await import('../../../shared/json-utils.mjs');
          const located = parseJsonDetailed(source);
          if (located.error) details = { ...details, ...located.error, message: details.message };
        } catch {
          // Keep the original JSON error if the locator itself cannot load.
        }
        const location = details.line ? ` at line ${details.line}, column ${details.column}` : '';
        throw new NexusError('INVALID_JSON', `Invalid JSON${location}: ${details.message}`, details);
      }
      const pretty = JSON.stringify(value, null, 2);
      return normalizeDocument({
        ...base,
        text: pretty,
        html: `<pre><code>${escapeHtml(pretty)}</code></pre>`,
        jsonValue: value
      });
    }
    default:
      throw new NexusError('UNSUPPORTED_FORMAT', `Reading ${format} documents is not supported.`);
  }
}

module.exports = {
  readDocument,
  readPdf,
  readOdt,
  jsonErrorDetails,
  sanitizeHtml,
  documentTextToHtml,
  titleFromPath
};
