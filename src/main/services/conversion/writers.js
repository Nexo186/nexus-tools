'use strict';

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const JSZip = require('jszip');
const PDFDocument = require('pdfkit');
const TurndownService = require('turndown');
const {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun
} = require('docx');
const { NexusError } = require('../../utils/errors');
const { escapeHtml, htmlDocument, htmlToBlocks, textToBlocks, blocksToHtml } = require('./document-model');
const { stringifyCsv, jsonToRows, rowsToObjects } = require('./csv');
const { writeRtf: createRtf } = require('./rtf');

const turndown = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' });

const FONT_DIR = path.join(__dirname, '..', '..', '..', 'assets', 'fonts');
const FONT_REGULAR = path.join(FONT_DIR, 'NotoSans-Regular.ttf');
const FONT_BOLD = path.join(FONT_DIR, 'NotoSans-Bold.ttf');

function blocksFor(model) {
  const blocks = htmlToBlocks(model.html);
  if (blocks.length) return blocks;
  return textToBlocks(model.text);
}

async function writeText(model, outputPath) {
  if (!model.text) throw new NexusError('NO_CONTENT', 'There is no text content to write.');
  await fsp.writeFile(outputPath, `${model.text}\n`, 'utf8');
}

async function writeMarkdown(model, outputPath) {
  let markdown;
  try {
    markdown = model.html ? turndown.turndown(model.html) : model.text;
  } catch {
    markdown = model.text;
  }
  if (!markdown || !markdown.trim()) throw new NexusError('NO_CONTENT', 'There is no content to write.');
  await fsp.writeFile(outputPath, `${markdown.trim()}\n`, 'utf8');
}

async function writeHtml(model, outputPath) {
  const body = model.html || blocksToHtml(textToBlocks(model.text));
  if (!body.trim()) throw new NexusError('NO_CONTENT', 'There is no content to write.');
  await fsp.writeFile(outputPath, htmlDocument(body, model.title), 'utf8');
}

async function writeRtf(model, outputPath) {
  if (!model.text) throw new NexusError('NO_CONTENT', 'There is no text content to write.');
  await fsp.writeFile(outputPath, createRtf(model.text), 'utf8');
}

function paragraphFromBlock(block) {
  if (/^h[1-6]$/.test(block.type)) {
    const level = Number(block.type[1]);
    const heading = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6][level - 1];
    return new Paragraph({ heading, children: [new TextRun({ text: block.text, bold: true })] });
  }
  if (block.type === 'bullet') {
    return new Paragraph({ bullet: { level: 0 }, children: [new TextRun(block.text)] });
  }
  if (block.type === 'list') {
    return (block.items || []).map((item) => new Paragraph({ bullet: { level: 0 }, children: [new TextRun(item)] }));
  }
  if (block.type === 'quote') {
    return new Paragraph({ children: [new TextRun({ text: block.text, italics: true })], indent: { left: 480 } });
  }
  if (block.type === 'code') {
    return new Paragraph({
      children: [new TextRun({ text: block.text, font: 'Courier New', size: 20 })],
      shading: { fill: 'F3F5F7' }
    });
  }
  return new Paragraph({ children: [new TextRun(block.text)], spacing: { after: 160 } });
}

async function writeDocx(model, outputPath) {
  const blocks = blocksFor(model);
  if (!blocks.length) throw new NexusError('NO_CONTENT', 'There is no content to write.');
  const children = [];
  for (const block of blocks) {
    const result = paragraphFromBlock(block);
    if (Array.isArray(result)) children.push(...result);
    else children.push(result);
  }
  const doc = new Document({
    creator: 'NEXUS Tools',
    title: model.title || 'Converted document',
    description: 'Converted locally by NEXUS Tools',
    sections: [{ properties: {}, children }]
  });
  const buffer = await Packer.toBuffer(doc);
  await fsp.writeFile(outputPath, buffer);
}

function xmlEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const ODT_MIMETYPE = 'application/vnd.oasis.opendocument.text';

function odtContentXml(blocks) {
  const body = blocks
    .map((block) => {
      if (/^h[1-6]$/.test(block.type)) {
        const level = Number(block.type[1]);
        return `<text:h text:outline-level="${level}" text:style-name="Heading_20_${level}">${xmlEscape(block.text)}</text:h>`;
      }
      if (block.type === 'bullet') {
        return `<text:p text:style-name="List_20_Paragraph">\u2022 ${xmlEscape(block.text)}</text:p>`;
      }
      if (block.type === 'code') {
        return `<text:p text:style-name="Preformatted_20_Text">${xmlEscape(block.text)}</text:p>`;
      }
      if (block.type === 'quote') {
        return `<text:p text:style-name="Quotations">${xmlEscape(block.text)}</text:p>`;
      }
      if (block.type === 'list') {
        return (block.items || [])
          .map((item) => `<text:p text:style-name="List_20_Paragraph">\u2022 ${xmlEscape(item)}</text:p>`)
          .join('\n');
      }
      return String(block.text || '')
        .split('\n')
        .map((line) => `<text:p text:style-name="Standard">${xmlEscape(line)}</text:p>`)
        .join('\n');
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.3">
<office:body><office:text>
${body}
</office:text></office:body>
</office:document-content>`;
}

function odtStylesXml() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.3">
<office:styles>
<style:style style:name="Standard" style:family="paragraph" style:class="text"/>
<style:style style:name="Heading_20_1" style:family="paragraph" style:class="text"><style:text-properties fo:font-size="20pt" fo:font-weight="bold"/></style:style>
<style:style style:name="Heading_20_2" style:family="paragraph" style:class="text"><style:text-properties fo:font-size="16pt" fo:font-weight="bold"/></style:style>
<style:style style:name="Heading_20_3" style:family="paragraph" style:class="text"><style:text-properties fo:font-size="14pt" fo:font-weight="bold"/></style:style>
<style:style style:name="Heading_20_4" style:family="paragraph" style:class="text"><style:text-properties fo:font-size="12pt" fo:font-weight="bold"/></style:style>
<style:style style:name="Heading_20_5" style:family="paragraph" style:class="text"><style:text-properties fo:font-weight="bold"/></style:style>
<style:style style:name="Heading_20_6" style:family="paragraph" style:class="text"><style:text-properties fo:font-weight="bold"/></style:style>
<style:style style:name="Preformatted_20_Text" style:family="paragraph" style:class="text"><style:text-properties style:font-name="Liberation Mono" fo:font-family="monospace"/></style:style>
<style:style style:name="Quotations" style:family="paragraph" style:class="text"><style:paragraph-properties fo:margin-left="0.5in"/><style:text-properties fo:font-style="italic"/></style:style>
<style:style style:name="List_20_Paragraph" style:family="paragraph" style:class="list"/>
</office:styles>
</office:document-styles>`;
}

function odtManifestXml() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
<manifest:file-entry manifest:full-path="/" manifest:media-type="${ODT_MIMETYPE}" manifest:version="1.3"/>
<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
<manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
<manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`;
}

function odtMetaXml(title) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" office:version="1.3">
<office:meta><dc:title>${xmlEscape(title || 'Converted document')}</dc:title><meta:generator>NEXUS Tools</meta:generator></office:meta>
</office:document-meta>`;
}

async function writeOdt(model, outputPath) {
  const blocks = blocksFor(model);
  if (!blocks.length) throw new NexusError('NO_CONTENT', 'There is no content to write.');
  const zip = new JSZip();
  zip.file('mimetype', ODT_MIMETYPE, { compression: 'STORE' });
  zip.file('content.xml', odtContentXml(blocks), { compression: 'DEFLATE' });
  zip.file('styles.xml', odtStylesXml(), { compression: 'DEFLATE' });
  zip.file('meta.xml', odtMetaXml(model.title), { compression: 'DEFLATE' });
  zip.file('META-INF/manifest.xml', odtManifestXml(), { compression: 'DEFLATE' });
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', mimeType: ODT_MIMETYPE });
  await fsp.writeFile(outputPath, buffer);
}

async function writeCsv(model, outputPath) {
  let rows = model.csvRows;
  if (!rows && model.jsonValue !== undefined) rows = jsonToRows(model.jsonValue);
  if (!rows) throw new NexusError('UNSUPPORTED_CONVERSION', 'This document has no tabular data to export as CSV.');
  const csv = stringifyCsv(rows);
  if (!csv.trim()) throw new NexusError('NO_CONTENT', 'There is no tabular content to write.');
  await fsp.writeFile(outputPath, `${csv}\r\n`, 'utf8');
}

async function writeJson(model, outputPath) {
  let value;
  if (model.jsonValue !== undefined) value = model.jsonValue;
  else if (model.csvRows) value = rowsToObjects(model.csvRows).objects;
  else throw new NexusError('UNSUPPORTED_CONVERSION', 'This document has no structured data to export as JSON.');
  await fsp.writeFile(outputPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function writePdf(model, outputPath) {
  return new Promise((resolve, reject) => {
    const blocks = blocksFor(model);
    if (!blocks.length) {
      reject(new NexusError('NO_CONTENT', 'There is no content to write.'));
      return;
    }
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 54, bottom: 54, left: 54, right: 54 },
      info: { Title: model.title || 'Converted document', Creator: 'NEXUS Tools', Producer: 'NEXUS Tools' },
      bufferPages: false,
      autoFirstPage: true
    });
    const stream = fs.createWriteStream(outputPath);
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    stream.on('error', fail);
    stream.on('finish', () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    });
    doc.on('error', fail);
    doc.pipe(stream);

    const hasRegular = fs.existsSync(FONT_REGULAR);
    const hasBold = fs.existsSync(FONT_BOLD);
    const regular = hasRegular ? FONT_REGULAR : 'Helvetica';
    const bold = hasBold ? FONT_BOLD : 'Helvetica-Bold';
    if (hasRegular) doc.registerFont('NexusRegular', FONT_REGULAR);
    if (hasBold) doc.registerFont('NexusBold', FONT_BOLD);
    const regularName = hasRegular ? 'NexusRegular' : regular;
    const boldName = hasBold ? 'NexusBold' : bold;

    try {
      for (const block of blocks) {
        if (/^h[1-6]$/.test(block.type)) {
          const level = Number(block.type[1]);
          const size = [24, 20, 16, 14, 12, 11][level - 1];
          doc.moveDown(level === 1 ? 0.3 : 0.15);
          doc.font(boldName).fontSize(size).fillColor('#111827').text(block.text, { lineGap: 2 });
          doc.moveDown(0.35);
        } else if (block.type === 'bullet' || block.type === 'list') {
          const items = block.type === 'list' ? block.items || [] : [block.text];
          doc.font(regularName).fontSize(10.5).fillColor('#1f2937');
          for (const item of items) doc.text(`\u2022  ${item}`, { indent: 12, lineGap: 2 });
          doc.moveDown(0.25);
        } else if (block.type === 'quote') {
          doc.font(regularName).fontSize(10.5).fillColor('#4b5563').text(block.text, { indent: 18, lineGap: 2 });
          doc.moveDown(0.3);
        } else if (block.type === 'code') {
          doc.font('Courier').fontSize(9).fillColor('#1f2937').text(block.text, { lineGap: 1 });
          doc.moveDown(0.35);
        } else {
          doc.font(regularName).fontSize(10.5).fillColor('#1f2937').text(block.text, { lineGap: 2, align: 'left' });
          doc.moveDown(0.45);
        }
      }
      doc.end();
    } catch (error) {
      fail(error);
      try {
        doc.end();
      } catch {
        // ignore
      }
    }
  });
}

async function writeDocument(model, format, outputPath) {
  switch (format) {
    case 'txt': return writeText(model, outputPath);
    case 'md': return writeMarkdown(model, outputPath);
    case 'html': return writeHtml(model, outputPath);
    case 'rtf': return writeRtf(model, outputPath);
    case 'docx': return writeDocx(model, outputPath);
    case 'odt': return writeOdt(model, outputPath);
    case 'pdf': return writePdf(model, outputPath);
    case 'csv': return writeCsv(model, outputPath);
    case 'json': return writeJson(model, outputPath);
    default: throw new NexusError('UNSUPPORTED_FORMAT', `Writing ${format} documents is not supported.`);
  }
}

module.exports = {
  writeDocument,
  writeText,
  writeMarkdown,
  writeHtml,
  writeRtf,
  writeDocx,
  writeOdt,
  writePdf,
  writeCsv,
  writeJson,
  blocksFor
};
