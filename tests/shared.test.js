'use strict';

const test = require('node:test');
const { before } = require('node:test');
const assert = require('node:assert/strict');

let textUtils;
let jsonUtils;

before(async () => {
  textUtils = await import('../src/shared/text-utils.mjs');
  jsonUtils = await import('../src/shared/json-utils.mjs');
});

test('text cleanup, whitespace and duplicate removal', () => {
  assert.equal(textUtils.cleanupText('a\r\n\r\n\r\nb  \n'), 'a\n\nb');
  assert.equal(textUtils.removeExtraWhitespace('a   b\t\tc\n\n\n\nd'), 'a b c\n\nd');
  assert.equal(textUtils.removeDuplicateLines('one\ntwo\none\nTHREE\nthree', { caseSensitive: false }), 'one\ntwo\nTHREE');
});

test('sorting, casing and counting', () => {
  assert.equal(textUtils.sortLines('b\nA\nc', { caseSensitive: false }), 'A\nb\nc');
  assert.equal(textUtils.sortLines('10\n2\n1', { numeric: true }), '1\n2\n10');
  assert.equal(textUtils.changeCase('hello WORLD', 'title'), 'Hello World');
  const stats = textUtils.countStats('one two\nthree\n\nfour');
  assert.equal(stats.words, 4);
  assert.equal(stats.lines, 4);
  assert.equal(stats.paragraphs, 2);
});

test('find/replace literal and regex modes', () => {
  assert.equal(textUtils.findReplace('a-a-A', 'a', 'b', { all: true, caseSensitive: true }), 'b-b-A');
  assert.equal(textUtils.findReplace('a-a-A', 'a', 'b', { all: true, caseSensitive: false }), 'b-b-b');
  assert.equal(textUtils.findReplace('a1 b2', '(\\w)(\\d)', '$2$1', { regex: true }), '1a 2b');
});

test('Base64 round-trips UTF-8 text', () => {
  const source = 'café — 日本語';
  assert.equal(textUtils.base64Decode(textUtils.base64Encode(source)), source);
  assert.throws(() => textUtils.base64Decode('%%%%'), /Base64/);
});

test('JSON parsing reports line and column', () => {
  const result = jsonUtils.parseJsonDetailed('{\n  "a": 1,\n  "b":\n}');
  assert.equal(result.valid, false);
  assert.ok(result.error.line >= 3);
  assert.ok(result.error.column >= 1);
  assert.equal(jsonUtils.formatJson('{"a":1}'), '{\n  "a": 1\n}');
  assert.equal(jsonUtils.minifyJson('{ "a": 1 }'), '{"a":1}');
});

test('JSON highlighting escapes HTML', () => {
  const html = jsonUtils.highlightJson('{"x":"<script>alert(1)</script>"}');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('structural JSON comparison ignores object key order', () => {
  const equal = jsonUtils.compareJson('{"a":1,"b":[1,2]}', '{"b":[1,2],"a":1}');
  assert.equal(equal.equal, true);
  const changed = jsonUtils.compareJson('{"a":1,"b":2}', '{"a":1,"b":3,"c":true}');
  assert.equal(changed.equal, false);
  assert.ok(changed.changes.some((change) => change.path === '$.b' && change.type === 'changed'));
  assert.ok(changed.changes.some((change) => change.path === '$.c' && change.type === 'added'));
});
