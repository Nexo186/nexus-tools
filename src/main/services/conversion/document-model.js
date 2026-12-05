'use strict';

const { htmlToText } = require('html-to-text');

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  ndash: '\u2013',
  mdash: '\u2014',
  hellip: '\u2026',
  copy: '\u00a9',
  reg: '\u00ae',
  trade: '\u2122'
};

function decodeEntities(value) {
  return String(value || '').replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripTags(value) {
  return decodeEntities(
    String(value || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|pre)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '\u2022 ')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Convert HTML into a small, format-neutral block list. This is intentionally
 * not a full DOM: it preserves the structure that our writers can represent
 * (headings, paragraphs, lists, quotes and code) and nothing is executed.
 */
function htmlToBlocks(html) {
  const source = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|iframe|object|embed)[^>]*>[\s\S]*?<\/\1>/gi, '');
  const blocks = [];
  const pattern = /<(h([1-6])|p|li|blockquote|pre|div|tr)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
  let match;
  while ((match = pattern.exec(source))) {
    const tag = match[1].toLowerCase();
    let text = stripTags(match[3]);
    if (tag === 'tr') {
      const cells = [...match[3].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => stripTags(cell[1]));
      if (cells.length) text = cells.join(' | ');
    }
    if (!text) continue;
    if (/^h[1-6]$/.test(tag)) blocks.push({ type: `h${tag[1]}`, text });
    else if (tag === 'li') blocks.push({ type: 'bullet', text });
    else if (tag === 'blockquote') blocks.push({ type: 'quote', text });
    else if (tag === 'pre') blocks.push({ type: 'code', text });
    else blocks.push({ type: 'p', text });
  }
  if (!blocks.length) {
    const text = stripTags(source);
    if (text) textToBlocks(text).forEach((block) => blocks.push(block));
  }
  return blocks;
}

function textToBlocks(text) {
  const normalized = String(text || '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];
  return normalized
    .split(/\n{2,}/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      if (/^#{1,6}\s/.test(chunk)) {
        const level = chunk.match(/^#+/)[0].length;
        return { type: `h${Math.min(6, level)}`, text: chunk.replace(/^#+\s*/, '') };
      }
      if (/^[-*]\s+/m.test(chunk) && chunk.split('\n').every((line) => /^[-*]\s+/.test(line.trim()))) {
        return { type: 'list', items: chunk.split('\n').map((line) => line.replace(/^[-*]\s+/, '').trim()) };
      }
      return { type: 'p', text: chunk };
    });
}

function blocksToHtml(blocks) {
  return blocks
    .map((block) => {
      if (block.type === 'h1' || block.type === 'h2' || block.type === 'h3' || block.type === 'h4' || block.type === 'h5' || block.type === 'h6') {
        return `<${block.type}>${escapeHtml(block.text)}</${block.type}>`;
      }
      if (block.type === 'bullet') return `<ul><li>${escapeHtml(block.text)}</li></ul>`;
      if (block.type === 'quote') return `<blockquote><p>${escapeHtml(block.text)}</p></blockquote>`;
      if (block.type === 'code') return `<pre><code>${escapeHtml(block.text)}</code></pre>`;
      if (block.type === 'list') return `<ul>${(block.items || []).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
      return `<p>${escapeHtml(block.text).replace(/\n/g, '<br>')}</p>`;
    })
    .join('\n');
}

function htmlDocument(body, title = 'Document') {
  const content = String(body || '');
  if (/<!doctype html>|<html[\s>]/i.test(content)) return content;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: system-ui, sans-serif; line-height: 1.55; max-width: 900px; margin: 2rem auto; padding: 0 1rem; color: #1c2430; }
  pre { background: #f4f6f8; padding: 1rem; overflow: auto; }
  blockquote { border-left: 3px solid #ccd4df; margin-left: 0; padding-left: 1rem; color: #495566; }
  table { border-collapse: collapse; }
  td, th { border: 1px solid #ccd4df; padding: .35rem .6rem; }
</style>
</head>
<body>
${content}
</body>
</html>`;
}

function toPlainText(html) {
  return htmlToText(String(html || ''), {
    wordwrap: false,
    selectors: [
      { selector: 'a', options: { hideLinkHrefIfSameAsText: true } },
      { selector: 'img', format: 'skip' },
      { selector: 'h1', options: { uppercase: false } },
      { selector: 'h2', options: { uppercase: false } },
      { selector: 'h3', options: { uppercase: false } }
    ]
  })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeDocument(model) {
  const text = String(model.text || '').replace(/\r\n?/g, '\n');
  const html = model.html || (text ? blocksToHtml(textToBlocks(text)) : '');
  return {
    text,
    html,
    title: model.title || 'Document',
    sourceFormat: model.sourceFormat,
    warnings: Array.isArray(model.warnings) ? model.warnings : [],
    csvRows: model.csvRows || null,
    csvHeaders: model.csvHeaders || null,
    jsonValue: Object.prototype.hasOwnProperty.call(model, 'jsonValue') ? model.jsonValue : undefined,
    meta: model.meta || {}
  };
}

module.exports = {
  decodeEntities,
  escapeHtml,
  stripTags,
  htmlToBlocks,
  textToBlocks,
  blocksToHtml,
  htmlDocument,
  toPlainText,
  normalizeDocument
};
