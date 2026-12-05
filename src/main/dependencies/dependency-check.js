'use strict';

const { spawnSync } = require('node:child_process');

const EXTERNAL_ENGINES = [
  {
    id: 'pandoc',
    label: 'Pandoc',
    commands: ['pandoc'],
    purpose: 'High-fidelity document conversion',
    install: {
      win32: 'winget install --id JohnMacFarlane.Pandoc',
      darwin: 'brew install pandoc',
      linux: 'sudo apt install pandoc'
    }
  },
  {
    id: 'libreoffice',
    label: 'LibreOffice',
    commands: process.platform === 'win32' ? ['soffice'] : ['soffice', 'libreoffice'],
    purpose: 'Office document conversion and PDF export',
    install: {
      win32: 'winget install --id TheDocumentFoundation.LibreOffice',
      darwin: 'brew install --cask libreoffice',
      linux: 'sudo apt install libreoffice'
    }
  },
  {
    id: 'pdftotext',
    label: 'pdftotext',
    commands: ['pdftotext'],
    purpose: 'Optional PDF text extraction helper',
    install: {
      win32: 'winget install --id Xpdf.XpdfReader',
      darwin: 'brew install poppler',
      linux: 'sudo apt install poppler-utils'
    }
  }
];

function findCommand(names) {
  const finder = process.platform === 'win32' ? 'where' : 'which';
  for (const name of names) {
    const result = spawnSync(finder, [name], { encoding: 'utf8', windowsHide: true });
    if (result.status === 0) {
      const first = (result.stdout || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean);
      return first || name;
    }
  }
  return null;
}

function detectExternalEngines() {
  return EXTERNAL_ENGINES.map((engine) => {
    const location = findCommand(engine.commands);
    return {
      id: engine.id,
      label: engine.label,
      available: Boolean(location),
      location,
      purpose: engine.purpose,
      install: engine.install[process.platform] || engine.install.linux
    };
  });
}

function getEngine(id) {
  return detectExternalEngines().find((engine) => engine.id === id) || null;
}

module.exports = { detectExternalEngines, getEngine, EXTERNAL_ENGINES };
