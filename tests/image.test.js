'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fsp = require('node:fs').promises;
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const sharp = require('sharp');
const { runImageBatch, processImage } = require('../src/main/services/image-service');
const { decodeBmp } = require('../src/main/services/images/bmp');

const FIXTURES = path.join(__dirname, '..', 'test-data', 'generated');
const PNG = path.join(FIXTURES, 'sample.png');
const JPG = path.join(FIXTURES, 'sample.jpg');
const WEBP = path.join(FIXTURES, 'sample.webp');
const BMP = path.join(FIXTURES, 'sample.bmp');

async function hash(filePath) {
  return crypto.createHash('sha256').update(await fsp.readFile(filePath)).digest('hex');
}

async function tempDir(t) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-img-test-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  return dir;
}

async function dimensions(filePath) {
  if (path.extname(filePath).toLowerCase() === '.bmp') {
    const bmp = decodeBmp(await fsp.readFile(filePath));
    return { width: bmp.width, height: bmp.height };
  }
  const meta = await sharp(await fsp.readFile(filePath)).metadata();
  return { width: meta.width, height: meta.height };
}

test('converts to PNG, JPEG, WebP and BMP', { timeout: 120000 }, async (t) => {
  const out = await tempDir(t);
  const before = await hash(PNG);
  for (const format of ['png', 'jpeg', 'webp', 'bmp']) {
    const result = await processImage({ inputPath: PNG, outputDir: out, operation: 'convert', options: { outputFormat: format, quality: 80 } });
    const stat = await fsp.stat(result.outputPath);
    assert.ok(stat.size > 0);
    const dims = await dimensions(result.outputPath);
    assert.equal(dims.width, 160);
    assert.equal(dims.height, 100);
  }
  assert.equal(await hash(PNG), before);
});

test('reads BMP input through the built-in codec', { timeout: 60000 }, async (t) => {
  const out = await tempDir(t);
  const result = await processImage({ inputPath: BMP, outputDir: out, operation: 'convert', options: { outputFormat: 'png' } });
  const meta = await sharp(await fsp.readFile(result.outputPath)).metadata();
  assert.equal(meta.width, 160);
  assert.equal(meta.height, 100);
});

test('resize, crop, rotate and compress produce expected dimensions', { timeout: 120000 }, async (t) => {
  const out = await tempDir(t);
  const resized = await processImage({ inputPath: PNG, outputDir: out, operation: 'resize', options: { width: 80, height: 50, fit: 'fill', outputFormat: 'png' } });
  assert.deepEqual(await dimensions(resized.outputPath), { width: 80, height: 50 });

  const cropped = await processImage({ inputPath: PNG, outputDir: out, operation: 'crop', options: { left: 10, top: 10, width: 50, height: 30, outputFormat: 'png' } });
  assert.deepEqual(await dimensions(cropped.outputPath), { width: 50, height: 30 });

  const rotated = await processImage({ inputPath: PNG, outputDir: out, operation: 'rotate', options: { angle: 90, outputFormat: 'png' } });
  assert.deepEqual(await dimensions(rotated.outputPath), { width: 100, height: 160 });

  const compressed = await processImage({ inputPath: JPG, outputDir: out, operation: 'compress', options: { quality: 40 } });
  assert.ok((await fsp.stat(compressed.outputPath)).size > 0);
});

test('batch processing handles mixed sources and continues after a bad file', { timeout: 120000 }, async (t) => {
  const out = await tempDir(t);
  const result = await runImageBatch({
    files: [PNG, JPG, WEBP, path.join(FIXTURES, 'corrupted.png')],
    outputDir: out,
    operation: 'convert',
    options: { outputFormat: 'webp', quality: 70 }
  });
  assert.equal(result.summary.total, 4);
  assert.equal(result.summary.succeeded, 3);
  assert.equal(result.summary.failed, 1);
  assert.ok(result.summary.totalOutputBytes > 0);
});

test('invalid crop and resize options are rejected', { timeout: 60000 }, async (t) => {
  const out = await tempDir(t);
  await assert.rejects(
    processImage({ inputPath: PNG, outputDir: out, operation: 'crop', options: { left: 0, top: 0, width: 999, height: 999, outputFormat: 'png' } }),
    (error) => error.code === 'INVALID_OPTIONS'
  );
  await assert.rejects(
    processImage({ inputPath: PNG, outputDir: out, operation: 'resize', options: { outputFormat: 'png' } }),
    (error) => error.code === 'INVALID_OPTIONS'
  );
});

test('same-format conversion into the source folder never overwrites the source', { timeout: 60000 }, async (t) => {
  const dir = await tempDir(t);
  const input = path.join(dir, 'source.png');
  await fsp.copyFile(PNG, input);
  const before = await hash(input);
  const result = await processImage({ inputPath: input, outputDir: dir, operation: 'convert', options: { outputFormat: 'png' } });
  assert.notEqual(result.outputPath, input);
  assert.equal(await hash(input), before);
});
