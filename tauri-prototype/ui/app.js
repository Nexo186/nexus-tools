const tauri = window.__TAURI__;
const invoke = tauri?.core?.invoke;

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

function toast(message, type = 'info') {
  const region = $('#toast-region');
  const node = document.createElement('div');
  node.className = `toast ${type}`;
  node.textContent = String(message);
  region.append(node);
  setTimeout(() => node.remove(), 5200);
}

async function copyText(value) {
  const text = String(value ?? '');
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

// --- Navigation -------------------------------------------------------------

const PAGE_TITLES = { home: 'Home', text: 'Text Toolkit', json: 'JSON Studio', about: 'About' };

function showPage(id) {
  for (const page of $$('.page')) page.hidden = page.id !== `page-${id}`;
  for (const link of $$('.nav-link')) link.classList.toggle('active', link.dataset.page === id);
  $('#page-title').textContent = PAGE_TITLES[id] || 'Home';
  if (id === 'text') $('#text-input').focus();
  if (id === 'json') $('#json-input').focus();
}

document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-page]');
  if (target) showPage(target.dataset.page);
});

// --- Text Toolkit -----------------------------------------------------------

const textInput = $('#text-input');
const textOutput = $('#text-output');
const textStats = $('#text-stats');

const transforms = {
  upper: (text) => text.toUpperCase(),
  lower: (text) => text.toLowerCase(),
  title: (text) => text.replace(/\S+/g, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()),
  cleanup: (text) => text.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim(),
  dedupe: (text) => {
    const seen = new Set();
    return text.split(/\r?\n/).filter((line) => {
      if (seen.has(line)) return false;
      seen.add(line);
      return true;
    }).join('\n');
  },
  sort: (text) => text.split(/\r?\n/).sort((a, b) => a.localeCompare(b)).join('\n')
};

function updateStats() {
  const value = textInput.value;
  const chars = [...value].length;
  const words = value.trim() ? value.trim().split(/\s+/).length : 0;
  const lines = value ? value.split(/\r?\n/).length : 0;
  textStats.textContent = `${chars} characters · ${words} words · ${lines} lines`;
}

textInput.addEventListener('input', updateStats);

for (const button of $$('[data-transform]')) {
  button.addEventListener('click', () => {
    textOutput.textContent = transforms[button.dataset.transform](textInput.value) || '(empty output)';
  });
}

$('#text-sample').addEventListener('click', () => {
  textInput.value = 'NEXUS Tools\nTauri prototype\nNEXUS Tools\nline with trailing spaces   ';
  updateStats();
});
$('#text-clear').addEventListener('click', () => {
  textInput.value = '';
  textOutput.textContent = 'Output appears here.';
  updateStats();
  textInput.focus();
});
$('#text-copy').addEventListener('click', async () => {
  toast(await copyText(textOutput.textContent) ? 'Output copied.' : 'Copy failed.', 'success');
});

// --- JSON Studio ------------------------------------------------------------

const jsonInput = $('#json-input');
const jsonOutput = $('#json-output');
const jsonError = $('#json-error');
const jsonStatus = $('#json-status');

function jsonErrorDetails(source, message) {
  const match = /position\s+(\d+)/i.exec(message || '');
  if (!match) return message;
  const position = Number(match[1]);
  const before = source.slice(0, position);
  const line = before.split('\n').length;
  const column = position - before.lastIndexOf('\n');
  return `${message} (line ${line}, column ${column})`;
}

function jsonOperation(mode) {
  const source = jsonInput.value;
  if (!source.trim()) {
    jsonError.hidden = true;
    jsonOutput.textContent = 'Enter some JSON first.';
    jsonStatus.textContent = 'Empty input.';
    return;
  }
  try {
    const value = JSON.parse(source);
    const rendered = mode === 'minify' ? JSON.stringify(value) : JSON.stringify(value, null, 2);
    jsonOutput.textContent = rendered;
    jsonError.hidden = true;
    jsonStatus.textContent = mode === 'validate' ? 'Valid JSON.' : mode === 'minify' ? 'Minified.' : 'Formatted.';
  } catch (error) {
    const message = jsonErrorDetails(source, error.message);
    jsonError.hidden = false;
    jsonError.textContent = `Invalid JSON: ${message}`;
    jsonOutput.textContent = '';
    jsonStatus.textContent = 'Invalid JSON.';
  }
}

for (const button of $$('[data-json]')) {
  button.addEventListener('click', () => jsonOperation(button.dataset.json));
}

$('#json-clear').addEventListener('click', () => {
  jsonInput.value = '';
  jsonOutput.textContent = 'Formatted JSON appears here.';
  jsonError.hidden = true;
  jsonStatus.textContent = 'No operation yet.';
  jsonInput.focus();
});
$('#json-copy').addEventListener('click', async () => {
  toast(await copyText(jsonOutput.textContent) ? 'Output copied.' : 'Copy failed.', 'success');
});

// --- Native file dialogs (Tauri commands) ------------------------------------

async function openFile(kind, target) {
  if (!invoke) {
    toast('Native file dialogs are only available in the Tauri app.', 'warning');
    return;
  }
  try {
    const path = await invoke('pick_file', { kind });
    if (!path) return;
    const text = await invoke('read_file', { path });
    target.value = text;
    target.dispatchEvent(new Event('input'));
    toast(`Opened ${path}`, 'success');
  } catch (error) {
    toast(String(error), 'error');
  }
}

async function saveFile(kind, target, defaultName) {
  if (!invoke) {
    toast('Native file dialogs are only available in the Tauri app.', 'warning');
    return;
  }
  try {
    const path = await invoke('save_file', { defaultName, content: target.value, kind });
    if (path) toast(`Saved ${path}`, 'success');
  } catch (error) {
    toast(String(error), 'error');
  }
}

$('#text-open').addEventListener('click', () => openFile('text', textInput));
$('#text-save').addEventListener('click', () => saveFile('text', textInput, 'text.txt'));
$('#json-open').addEventListener('click', () => openFile('json', jsonInput));
$('#json-save').addEventListener('click', () => saveFile('json', jsonInput, 'document.json'));

updateStats();
if (!invoke) {
  toast('Running outside Tauri: native file dialogs are unavailable.', 'warning');
}
