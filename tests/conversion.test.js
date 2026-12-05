'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { getCapabilities } = require('../src/main/services/conversion/registry');
const { convertFile, convertBatch } = require('../src/main/services/conversion');

const FIXTURES = path.join(__dirname, '..', 'test-data', 'generated');
const FIXTURE_FILES = {
  txt: 'sample.txt',
  md: 'sample.md',
  html: 'sample.html',
  docx: 'sample.docx',
  pdf: 'sample.pdf',
  rtf: 'sample.rtf',
  odt: 'sample.odt',
  csv: 'sample.csv',
  json: 'sample.json'
};

function fixture(format) {
  return path.join(FIXTURES, FIXTURE_FILES[format]);
}

async function hash(filePath) {
  return crypto.createHash('sha256').update(await fsp.readFile(filePath)).digest('hex');
}

test('every declared built-in conversion path produces a validated output', { timeout: 600000 }, async (t) => {
  const tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-conv-'));
  const before = new Map();
  for (const file of Object.values(FIXTURE_FILES)) before.set(file, await hash(path.join(FIXTURES, file)));

  const capabilities = getCapabilities([]).filter((capability) => capability.engine === 'builtin');
  assert.ok(capabilities.length > 40, 'expected a substantial built-in capability matrix');

  for (const capability of capabilities) {
    await t.test(`${capability.from} -> ${capability.to}`, async () => {
      const outputDir = path.join(tempRoot, `${capability.from}-${capability.to}`);
      await fsp.mkdir(outputDir, { recursive: true });
      const result = await convertFile({
        inputPath: fixture(capability.from),
        outputDir,
        targetFormat: capability.to
      });
      assert.ok(result.outputPath, 'output path');
      const stat = await fsp.stat(result.outputPath);
      assert.ok(stat.size > 0, 'output is not empty');
      assert.notEqual(path.resolve(result.outputPath), path.resolve(fixture(capability.from)), 'never overwrites input');
    });
  }

  for (const [file, expected] of before) {
    assert.equal(await hash(path.join(FIXTURES, file)), expected, `${file} must remain unchanged`);
  }
  await fsp.rm(tempRoot, { recursive: true, force: true });
});

test('content markers survive appropriate conversions', { timeout: 120000 }, async (t) => {
  const tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-marker-'));
  t.after(() => fsp.rm(tempRoot, { recursive: true, force: true }));

  const txtToMd = await convertFile({ inputPath: fixture('txt'), outputDir: tempRoot, targetFormat: 'md' });
  const markdown = await fsp.readFile(txtToMd.outputPath, 'utf8');
  assert.match(markdown.replace(/\\([_*])/g, '$1'), /TXT_FIXTURE_MARKER/);

  const mdToHtml = await convertFile({ inputPath: fixture('md'), outputDir: tempRoot, targetFormat: 'html' });
  const mdHtml = await fsp.readFile(mdToHtml.outputPath, 'utf8');
  assert.match(mdHtml, /<h1>NEXUS Markdown fixture<\/h1>/);
  assert.match(mdHtml, /MD_FIXTURE_MARKER/);

  const docxToTxt = await convertFile({ inputPath: fixture('docx'), outputDir: tempRoot, targetFormat: 'txt' });
  assert.match(await fsp.readFile(docxToTxt.outputPath, 'utf8'), /DOCX_FIXTURE_MARKER/);

  const pdfToTxt = await convertFile({ inputPath: fixture('pdf'), outputDir: tempRoot, targetFormat: 'txt' });
  assert.match(await fsp.readFile(pdfToTxt.outputPath, 'utf8'), /PDF fixture/);

  const csvToJson = await convertFile({ inputPath: fixture('csv'), outputDir: tempRoot, targetFormat: 'json' });
  const csvJson = JSON.parse(await fsp.readFile(csvToJson.outputPath, 'utf8'));
  assert.equal(csvJson.length, 3);
  assert.equal(csvJson[0].name, 'alpha');
  assert.equal(csvJson[0].role, 'Writer, editor');

  const jsonToCsv = await convertFile({ inputPath: fixture('json'), outputDir: tempRoot, targetFormat: 'csv' });
  const csvText = await fsp.readFile(jsonToCsv.outputPath, 'utf8');
  assert.match(csvText, /name,role,score,active/);
  assert.match(csvText, /alpha/);
});

test('generated DOCX and ODT outputs are readable again', { timeout: 120000 }, async (t) => {
  const tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-roundtrip-'));
  t.after(() => fsp.rm(tempRoot, { recursive: true, force: true }));
  const docx = await convertFile({ inputPath: fixture('txt'), outputDir: tempRoot, targetFormat: 'docx' });
  const docxBack = await convertFile({ inputPath: docx.outputPath, outputDir: tempRoot, targetFormat: 'txt' });
  assert.match(await fsp.readFile(docxBack.outputPath, 'utf8'), /TXT_FIXTURE_MARKER/);

  const odt = await convertFile({ inputPath: fixture('txt'), outputDir: tempRoot, targetFormat: 'odt' });
  const odtBack = await convertFile({ inputPath: odt.outputPath, outputDir: tempRoot, targetFormat: 'txt' });
  assert.match(await fsp.readFile(odtBack.outputPath, 'utf8'), /TXT_FIXTURE_MARKER/);
});

test('existing outputs are never overwritten without an explicit choice', { timeout: 120000 }, async (t) => {
  const tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-overwrite-'));
  t.after(() => fsp.rm(tempRoot, { recursive: true, force: true }));
  const first = await convertFile({ inputPath: fixture('txt'), outputDir: tempRoot, targetFormat: 'md' });
  const firstContent = await fsp.readFile(first.outputPath, 'utf8');
  const second = await convertFile({ inputPath: fixture('txt'), outputDir: tempRoot, targetFormat: 'md' });
  assert.notEqual(second.outputPath, first.outputPath);
  assert.equal(await fsp.readFile(first.outputPath, 'utf8'), firstContent);

  const overwritten = await convertFile({ inputPath: fixture('txt'), outputDir: tempRoot, targetFormat: 'md', overwrite: true });
  assert.equal(overwritten.outputPath, first.outputPath);
  assert.deepEqual((await fsp.readdir(tempRoot)).filter((name) => name.startsWith('.nexus-backup-')), []);
});

test('same-format conversion into the source folder never overwrites the input', { timeout: 120000 }, async (t) => {
  const tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-same-format-'));
  t.after(() => fsp.rm(tempRoot, { recursive: true, force: true }));
  const input = path.join(tempRoot, 'source.txt');
  await fsp.copyFile(fixture('txt'), input);
  const before = await hash(input);
  const result = await convertFile({ inputPath: input, outputDir: tempRoot, targetFormat: 'txt' });
  assert.notEqual(path.resolve(result.outputPath), path.resolve(input));
  assert.equal(await hash(input), before);
});

test('mismatched, corrupted and empty inputs fail with clear errors', { timeout: 120000 }, async (t) => {
  const tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-errors-'));
  t.after(() => fsp.rm(tempRoot, { recursive: true, force: true }));

  await assert.rejects(
    convertFile({ inputPath: path.join(FIXTURES, 'fake.pdf'), outputDir: tempRoot, targetFormat: 'txt' }),
    (error) => error.code === 'FORMAT_MISMATCH'
  );
  await assert.rejects(
    convertFile({ inputPath: path.join(FIXTURES, 'corrupted.pdf'), outputDir: tempRoot, targetFormat: 'txt' }),
    (error) => ['INVALID_PDF', 'UNSUPPORTED_FORMAT'].includes(error.code)
  );
  await assert.rejects(
    convertFile({ inputPath: path.join(FIXTURES, 'corrupted.docx'), outputDir: tempRoot, targetFormat: 'txt' }),
    (error) => ['CORRUPTED_ARCHIVE', 'INVALID_DOCX'].includes(error.code)
  );
  await assert.rejects(
    convertFile({ inputPath: path.join(FIXTURES, 'corrupted.json'), outputDir: tempRoot, targetFormat: 'txt' }),
    (error) => error.code === 'INVALID_JSON'
  );
  await assert.rejects(
    convertFile({ inputPath: path.join(FIXTURES, 'empty.txt'), outputDir: tempRoot, targetFormat: 'md' }),
    (error) => error.code === 'EMPTY_FILE'
  );
  await assert.rejects(
    convertFile({ inputPath: path.join(FIXTURES, 'unsupported.xyz'), outputDir: tempRoot, targetFormat: 'txt' }),
    (error) => error.code === 'UNSUPPORTED_FORMAT'
  );
  await assert.rejects(
    convertFile({ inputPath: fixture('pdf'), outputDir: tempRoot, targetFormat: 'csv' }),
    (error) => error.code === 'UNSUPPORTED_CONVERSION'
  );
});

test('batch conversion reports per-file results and keeps going after a failure', { timeout: 120000 }, async (t) => {
  const tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-batch-'));
  t.after(() => fsp.rm(tempRoot, { recursive: true, force: true }));
  const result = await convertBatch({
    files: [fixture('txt'), path.join(FIXTURES, 'corrupted.json'), fixture('md')],
    outputDir: tempRoot,
    targetFormat: 'html'
  });
  assert.equal(result.summary.total, 3);
  assert.equal(result.summary.succeeded, 2);
  assert.equal(result.summary.failed, 1);
  assert.equal(result.results.filter((entry) => entry.status === 'success').length, 2);
});

test('batch overwrite never lets two inputs clobber each other', { timeout: 120000 }, async (t) => {
  const tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-batch-overwrite-'));
  t.after(() => fsp.rm(tempRoot, { recursive: true, force: true }));
  const firstDir = path.join(tempRoot, 'one');
  const secondDir = path.join(tempRoot, 'two');
  const out = path.join(tempRoot, 'out');
  await fsp.mkdir(firstDir, { recursive: true });
  await fsp.mkdir(secondDir, { recursive: true });
  await fsp.mkdir(out, { recursive: true });
  const first = path.join(firstDir, 'same.txt');
  const second = path.join(secondDir, 'same.txt');
  await fsp.writeFile(first, 'first document');
  await fsp.writeFile(second, 'second document');
  const result = await convertBatch({ files: [first, second], outputDir: out, targetFormat: 'md', overwrite: true });
  assert.equal(result.summary.succeeded, 2);
  const outputs = result.results.map((entry) => entry.outputPath);
  assert.equal(new Set(outputs).size, 2);
  for (const output of outputs) assert.ok((await fsp.stat(output)).size > 0);
});

test('batch conversion honours cancellation and emits progress', { timeout: 120000 }, async (t) => {
  const tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-cancel-'));
  t.after(() => fsp.rm(tempRoot, { recursive: true, force: true }));
  const controller = new AbortController();
  controller.abort();
  const events = [];
  const result = await convertBatch({
    files: [fixture('txt'), fixture('md')],
    outputDir: tempRoot,
    targetFormat: 'html'
  }, {
    signal: controller.signal,
    onProgress: (event) => events.push(event)
  });
  assert.equal(result.summary.total, 2);
  assert.equal(result.summary.cancelled, 2);
  assert.equal(result.summary.succeeded, 0);
  assert.deepEqual(await fsp.readdir(tempRoot), []);
  assert.deepEqual(events.map((event) => event.type), ['file', 'file', 'done']);
});
