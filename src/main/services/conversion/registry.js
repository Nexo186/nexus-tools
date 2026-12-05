'use strict';

const { DOCUMENT_FORMATS } = require('./formats');

const TEXT_SOURCES = ['txt', 'md', 'html', 'rtf', 'docx', 'odt'];
const TEXT_TARGETS = ['txt', 'md', 'html', 'docx', 'pdf', 'rtf', 'odt'];
const PDF_TARGETS = ['txt', 'md', 'html', 'docx', 'rtf', 'odt'];
const DATA_TARGETS = ['txt', 'md', 'html', 'docx', 'pdf', 'rtf', 'odt', 'csv', 'json'];

function noteFor(from, to, engine) {
  if (engine === 'libreoffice') return 'High-fidelity conversion using the installed LibreOffice engine.';
  if (engine === 'pandoc') return 'Structure-preserving conversion using the installed Pandoc engine.';
  if (to === 'pdf') return 'Built-in PDF writer. Text and basic structure are preserved; complex page layout is simplified.';
  if (from === 'pdf') return 'PDF text is extracted first. Complex layout, images and tables may not survive.';
  if (to === 'csv' || to === 'json') return 'Structured data export. Nested values are serialized.';
  if (['docx', 'odt', 'rtf'].includes(to)) return 'Basic document structure is preserved. Complex styling may be simplified.';
  if (from === 'docx' || from === 'odt') return 'Read with the built-in document reader. Complex formatting may be simplified.';
  return 'Built-in conversion. Text and basic structure are preserved.';
}

function qualityFor(from, to, engine) {
  if (engine !== 'builtin') return 'high';
  if (to === 'pdf') return 'layout-limited';
  if (from === 'pdf') return 'text-only';
  if (['docx', 'odt', 'rtf'].includes(from) && ['docx', 'odt', 'rtf'].includes(to)) return 'text-only';
  return 'basic';
}

function addBuiltin(capabilities, from, to) {
  if (!DOCUMENT_FORMATS[from] || !DOCUMENT_FORMATS[to]) return;
  if (from === to && ['pdf', 'docx', 'odt', 'rtf'].includes(from)) return;
  if (from === 'pdf' && to === 'pdf') return;
  capabilities.push({
    from,
    to,
    engine: 'builtin',
    engineLabel: 'Built-in',
    quality: qualityFor(from, to, 'builtin'),
    note: noteFor(from, to, 'builtin')
  });
}

function addExternal(capabilities, from, to, engine) {
  if (!DOCUMENT_FORMATS[from] || !DOCUMENT_FORMATS[to]) return;
  const engineLabel = engine === 'pandoc' ? 'Pandoc' : 'LibreOffice';
  capabilities.push({
    from,
    to,
    engine,
    engineLabel,
    quality: 'high',
    note: noteFor(from, to, engine)
  });
}

function getCapabilities(engines = []) {
  const capabilities = [];
  for (const from of TEXT_SOURCES) {
    for (const to of TEXT_TARGETS) addBuiltin(capabilities, from, to);
  }
  for (const to of PDF_TARGETS) addBuiltin(capabilities, 'pdf', to);
  for (const to of DATA_TARGETS) {
    addBuiltin(capabilities, 'csv', to);
    addBuiltin(capabilities, 'json', to);
  }

  const available = new Map(engines.map((engine) => [engine.id, engine.available]));
  if (available.get('pandoc')) {
    const pandocFormats = ['txt', 'md', 'html', 'docx', 'odt', 'rtf'];
    for (const from of pandocFormats) {
      for (const to of pandocFormats) {
        if (from !== to) addExternal(capabilities, from, to, 'pandoc');
      }
    }
  }
  if (available.get('libreoffice')) {
    const loSources = ['txt', 'html', 'docx', 'odt', 'rtf'];
    const loTargets = ['pdf', 'docx', 'odt', 'rtf', 'txt', 'html'];
    for (const from of loSources) {
      for (const to of loTargets) {
        if (from !== to) addExternal(capabilities, from, to, 'libreoffice');
      }
    }
  }
  return capabilities;
}

function getMatrix(engines = []) {
  const capabilities = getCapabilities(engines);
  const matrix = {};
  for (const format of Object.keys(DOCUMENT_FORMATS)) matrix[format] = [];
  for (const capability of capabilities) matrix[capability.from].push(capability);
  for (const from of Object.keys(matrix)) {
    matrix[from].sort((a, b) => {
      const target = a.to.localeCompare(b.to);
      if (target !== 0) return target;
      if (a.engine === b.engine) return 0;
      return a.engine === 'builtin' ? 1 : -1;
    });
  }
  return matrix;
}

function findCapability(capabilities, from, to, { preferExternal = false } = {}) {
  const matches = capabilities.filter((capability) => capability.from === from && capability.to === to);
  if (!matches.length) return null;
  if (preferExternal) {
    const external = matches.find((capability) => capability.engine !== 'builtin');
    if (external) return external;
  }
  return matches.find((capability) => capability.engine === 'builtin') || matches[0];
}

module.exports = { getCapabilities, getMatrix, findCapability, noteFor, qualityFor };
