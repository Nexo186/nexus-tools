'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fsp = require('node:fs').promises;
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { PDFDocument } = require('pdf-lib');
const { inspectPdf, runPdfOperation, parsePageSelection, parseReorder, extractText } = require('../src/main/services/pdf-service');

const FIXTURES = path.join(__dirname, '..', 'test-data', 'generated');
const SAMPLE = path.join(FIXTURES, 'sample.pdf');
const SECOND = path.join(FIXTURES, 'sample-second.pdf');

async function hash(filePath) {
  return crypto.createHash('sha256').update(await fsp.readFile(filePath)).digest('hex');
}

async function pageCount(filePath) {
  const pdf = await PDFDocument.load(await fsp.readFile(filePath));
  return pdf.getPageCount();
}

async function tempDir(t) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-pdf-test-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('page selection parsing validates ranges', () => {
  assert.deepEqual(parsePageSelection('1-2,4', 5), [1, 2, 4]);
  assert.deepEqual(parsePageSelection('all', 3), [1, 2, 3]);
  assert.deepEqual(parsePageSelection('', 3, { allowEmpty: true }), []);
  assert.throws(() => parsePageSelection('0', 3), (error) => error.code === 'INVALID_PAGES');
  assert.throws(() => parsePageSelection('4', 3), (error) => error.code === 'INVALID_PAGES');
  assert.throws(() => parsePageSelection('3-1', 3), (error) => error.code === 'INVALID_PAGES');
  assert.deepEqual(parseReorder('3,1,2', 3), [3, 1, 2]);
  assert.throws(() => parseReorder('1,2', 3), (error) => error.code === 'INVALID_PAGES');
  assert.throws(() => parseReorder('1,1,2', 3), (error) => error.code === 'INVALID_PAGES');
});

test('inspect reports pages, dimensions and a bounded preview', { timeout: 60000 }, async (t) => {
  const info = await inspectPdf(SAMPLE);
  assert.equal(info.pageCount, 3);
  assert.equal(info.pages.length, 3);
  assert.ok(info.pages[0].width > 0 && info.pages[0].height > 0);
  assert.ok(info.previewBase64 && info.previewMime === 'application/pdf');
});

test('all PDF operations create valid outputs and never modify inputs', { timeout: 180000 }, async (t) => {
  const out = await tempDir(t);
  const before = await hash(SAMPLE);
  const secondBefore = await hash(SECOND);

  const merge = await runPdfOperation({ inputs: [SAMPLE, SECOND], outputDir: out, operation: 'merge' });
  assert.equal(await pageCount(merge.outputs[0].outputPath), 4);

  const split = await runPdfOperation({ inputs: [SAMPLE], outputDir: out, operation: 'split' });
  assert.equal(split.outputs.length, 3);
  for (const output of split.outputs) assert.equal(await pageCount(output.outputPath), 1);

  const splitRanges = await runPdfOperation({ inputs: [SAMPLE], outputDir: out, operation: 'split', options: { ranges: '1-2,3' } });
  assert.equal(splitRanges.outputs.length, 2);
  assert.equal(await pageCount(splitRanges.outputs[0].outputPath), 2);

  const extract = await runPdfOperation({ inputs: [SAMPLE], outputDir: out, operation: 'extract', options: { pages: '1,3' } });
  assert.equal(await pageCount(extract.outputs[0].outputPath), 2);

  const rotate = await runPdfOperation({ inputs: [SAMPLE], outputDir: out, operation: 'rotate', options: { pages: '1', angle: 90 } });
  const rotated = await PDFDocument.load(await fsp.readFile(rotate.outputs[0].outputPath));
  assert.equal(rotated.getPage(0).getRotation().angle, 90);

  const reorder = await runPdfOperation({ inputs: [SAMPLE], outputDir: out, operation: 'reorder', options: { order: '3,1,2' } });
  assert.equal(await pageCount(reorder.outputs[0].outputPath), 3);

  const deleted = await runPdfOperation({ inputs: [SAMPLE], outputDir: out, operation: 'delete', options: { pages: '2' } });
  assert.equal(await pageCount(deleted.outputs[0].outputPath), 2);

  const compressed = await runPdfOperation({ inputs: [SAMPLE], outputDir: out, operation: 'compress', options: { removeMetadata: true } });
  assert.equal(await pageCount(compressed.outputs[0].outputPath), 3);

  const watermarked = await runPdfOperation({ inputs: [SAMPLE], outputDir: out, operation: 'watermark', options: { text: 'CONFIDENTIAL', opacity: 0.2, fontSize: 36 } });
  assert.equal(await pageCount(watermarked.outputs[0].outputPath), 3);

  const text = await runPdfOperation({ inputs: [SAMPLE], outputDir: out, operation: 'extract-text' });
  assert.match(text.outputs[0].text, /PDF fixture/);
  assert.ok((await fsp.stat(text.outputs[0].outputPath)).size > 0);

  assert.equal(await hash(SAMPLE), before);
  assert.equal(await hash(SECOND), secondBefore);
});

test('invalid page selections fail without creating output', { timeout: 60000 }, async (t) => {
  const out = await tempDir(t);
  await assert.rejects(
    runPdfOperation({ inputs: [SAMPLE], outputDir: out, operation: 'extract', options: { pages: '99' } }),
    (error) => error.code === 'INVALID_PAGES'
  );
  await assert.rejects(
    runPdfOperation({ inputs: [SAMPLE], outputDir: out, operation: 'delete', options: { pages: '1-3' } }),
    (error) => error.code === 'INVALID_PAGES'
  );
  await assert.rejects(
    runPdfOperation({ inputs: [SAMPLE], outputDir: out, operation: 'watermark', options: { text: '' } }),
    (error) => error.code === 'INVALID_WATERMARK'
  );
  assert.deepEqual(await fsp.readdir(out), []);
});

test('text extraction returns selectable PDF text', { timeout: 60000 }, async () => {
  const result = await extractText(SAMPLE);
  assert.match(result.text, /PDF fixture - page 1/);
  // pdftotext is used when installed; the built-in extractor is the fallback.
  assert.ok(['builtin', 'pdftotext'].includes(result.engine), `unexpected engine: ${result.engine}`);
});

test('existing PDF outputs are renamed unless overwrite is explicit', { timeout: 60000 }, async (t) => {
  const out = await tempDir(t);
  const first = await runPdfOperation({ inputs: [SAMPLE], outputDir: out, operation: 'extract', options: { pages: '1' } });
  const second = await runPdfOperation({ inputs: [SAMPLE], outputDir: out, operation: 'extract', options: { pages: '1' } });
  assert.notEqual(first.outputs[0].outputPath, second.outputs[0].outputPath);
  const third = await runPdfOperation({ inputs: [SAMPLE], outputDir: out, operation: 'extract', options: { pages: '1' }, overwrite: true });
  assert.equal(third.outputs[0].outputPath, first.outputs[0].outputPath);
});
