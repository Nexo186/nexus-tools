import { el, basename, debounce, copyText } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { card, field, select, checkbox, alertBox } from '../components/ui.js';
import { toast, toastError } from '../components/toast.js';
import { unwrap } from '../bridge.js';
import {
  cleanupText,
  removeExtraWhitespace,
  removeDuplicateLines,
  sortLines,
  changeCase,
  countStats,
  findReplace,
  base64Encode,
  base64Decode,
  linesToNumbered
} from '../../../shared/text-utils.mjs';

export const meta = {
  id: 'text',
  title: 'Text Toolkit',
  description: 'Clean, sort, deduplicate, count, find/replace, number and Base64-encode text. Every operation runs instantly on this device.',
  category: 'Text Tools',
  categoryId: 'text-tools',
  icon: 'text'
};

export async function render(container) {
  const editor = el('textarea', {
    class: 'text-editor',
    spellcheck: false,
    placeholder: 'Paste or type text here…',
    'aria-label': 'Text editor'
  });
  const statsHost = el('div', { class: 'stats-strip' });
  const history = [];
  let currentFile = null;

  function pushHistory() {
    if (history[history.length - 1] === editor.value) return;
    history.push(editor.value);
    if (history.length > 30) history.shift();
    undoButton.disabled = history.length === 0;
  }

  function applyTransform(fn, label) {
    try {
      const next = fn(editor.value);
      if (next === editor.value) {
        toast('Nothing changed.', { type: 'info' });
        return;
      }
      pushHistory();
      editor.value = next;
      updateStats();
      toast(`${label} applied.`, { type: 'success', duration: 2200 });
    } catch (error) {
      toastError(error, label);
    }
  }

  function updateStats() {
    const stats = countStats(editor.value);
    statsHost.replaceChildren(
      ...[
        [stats.characters.toLocaleString(), 'Characters'],
        [stats.words.toLocaleString(), 'Words'],
        [stats.lines.toLocaleString(), 'Lines'],
        [stats.paragraphs.toLocaleString(), 'Paragraphs']
      ].map(([value, label]) => el('div', { class: 'stat-cell' },
        el('div', { class: 'stat-cell-value' }, value),
        el('div', { class: 'stat-cell-label' }, label)
      ))
    );
  }
  const debouncedStats = debounce(updateStats, 100);
  editor.addEventListener('input', debouncedStats);

  const undoButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('undo', 14), 'Undo');
  undoButton.disabled = true;
  undoButton.addEventListener('click', () => {
    if (!history.length) return;
    editor.value = history.pop();
    undoButton.disabled = history.length === 0;
    updateStats();
  });

  const copyButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('copy', 14), 'Copy');
  copyButton.addEventListener('click', async () => {
    await copyText(editor.value);
    toast('Text copied.', { type: 'success' });
  });
  const openButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('folder', 14), 'Open');
  openButton.addEventListener('click', async () => {
    try {
      const result = await unwrap(window.nexus.dialogs.openFile({ kind: 'text', title: 'Open text file' }));
      if (result.canceled || !result.file) return;
      const file = await unwrap(window.nexus.files.readText(result.file));
      currentFile = file.path;
      pushHistory();
      editor.value = file.text;
      updateStats();
      toast(`Opened ${file.fileName}`, { type: 'success' });
    } catch (error) {
      toastError(error, 'Could not open text file');
    }
  });
  const saveButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('save', 14), 'Save');
  saveButton.addEventListener('click', async () => {
    try {
      const saved = await unwrap(window.nexus.dialogs.saveFile({
        defaultName: currentFile ? basename(currentFile) : 'text.txt',
        content: editor.value,
        kind: 'text',
        title: 'Save text'
      }));
      if (!saved.canceled) toast(`Saved ${basename(saved.file)}`, { type: 'success' });
    } catch (error) {
      toastError(error, 'Could not save text');
    }
  });
  const clearButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('broom', 14), 'Clear');
  clearButton.addEventListener('click', () => {
    if (!editor.value) return;
    pushHistory();
    editor.value = '';
    updateStats();
    editor.focus();
  });

  const findInput = el('input', { class: 'input', placeholder: 'Find…' });
  const replaceInput = el('input', { class: 'input', placeholder: 'Replace with…' });
  const findCase = checkbox('Case sensitive', true);
  const findRegex = checkbox('Regular expression', false);
  const replaceButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('replace', 14), 'Replace all');
  replaceButton.addEventListener('click', () => {
    if (!findInput.value) {
      toast('Enter something to find.', { type: 'warning' });
      return;
    }
    applyTransform((value) => findReplace(value, findInput.value, replaceInput.value, {
      all: true,
      caseSensitive: findCase.input.checked,
      regex: findRegex.input.checked
    }), 'Find and replace');
  });

  const duplicateCase = checkbox('Case sensitive', true);
  const duplicateTrim = checkbox('Trim lines before comparing', false);
  const dedupeButton = el('button', { class: 'btn', type: 'button' }, 'Remove duplicate lines');
  dedupeButton.addEventListener('click', () => applyTransform((value) => removeDuplicateLines(value, {
    caseSensitive: duplicateCase.input.checked,
    trim: duplicateTrim.input.checked
  }), 'Remove duplicates'));

  const sortDirection = select([{ value: 'asc', label: 'Ascending' }, { value: 'desc', label: 'Descending' }]);
  const sortCase = checkbox('Case sensitive', true);
  const sortNumeric = checkbox('Natural number order', true);
  const sortButton = el('button', { class: 'btn', type: 'button' }, 'Sort lines');
  sortButton.addEventListener('click', () => applyTransform((value) => sortLines(value, {
    direction: sortDirection.value,
    caseSensitive: sortCase.input.checked,
    numeric: sortNumeric.input.checked
  }), 'Sort lines'));

  const opGrid = el('div', { class: 'text-op-grid' },
    opButton('Clean up text', 'broom', () => applyTransform(cleanupText, 'Clean up')),
    opButton('Remove extra spaces', 'compress', () => applyTransform(removeExtraWhitespace, 'Whitespace cleanup')),
    opButton('UPPERCASE', 'case', () => applyTransform((value) => changeCase(value, 'upper'), 'Uppercase')),
    opButton('lowercase', 'case', () => applyTransform((value) => changeCase(value, 'lower'), 'Lowercase')),
    opButton('Title Case', 'case', () => applyTransform((value) => changeCase(value, 'title'), 'Title case')),
    opButton('Sentence case', 'case', () => applyTransform((value) => changeCase(value, 'sentence'), 'Sentence case')),
    opButton('Base64 encode', 'base64', () => applyTransform(base64Encode, 'Base64 encode')),
    opButton('Base64 decode', 'base64', () => applyTransform(base64Decode, 'Base64 decode')),
    opButton('Add line numbers', 'list', () => applyTransform(linesToNumbered, 'Line numbers'))
  );

  function opButton(label, iconName, onClick) {
    const button = el('button', { class: 'btn', type: 'button' }, icon(iconName, 14), label);
    button.addEventListener('click', onClick);
    return button;
  }

  const editorPanel = el('section', { class: 'text-editor' },
    el('div', { class: 'editor-head' },
      el('div', { class: 'editor-title' }, 'Text'),
      el('div', { class: 'editor-actions' }, undoButton, openButton, saveButton, copyButton, clearButton)
    ),
    editor,
    el('div', { style: { padding: '9px 11px', borderTop: '1px solid var(--border-soft)' } }, statsHost)
  );

  const sidePanel = el('div', { class: 'text-tools-panel' },
    card({ title: 'Find & replace', body: el('div', { class: 'stack' }, findInput, replaceInput, el('div', { class: 'row' }, findCase.element, findRegex.element), replaceButton) }),
    card({ title: 'Transform', body: el('div', { class: 'stack' }, opGrid) }),
    card({ title: 'Sort lines', body: el('div', { class: 'stack' }, el('div', { class: 'field-row' }, field('Order', sortDirection)), sortCase.element, sortNumeric.element, sortButton) }),
    card({ title: 'Deduplicate', body: el('div', { class: 'stack' }, duplicateCase.element, duplicateTrim.element, dedupeButton) }),
    card({ title: 'Encoding', body: alertBox({ title: 'UTF-8 Base64', message: 'Encoding and decoding use UTF-8 text. Binary data is not supported here.', variant: 'info' }) })
  );

  container.append(el('div', { class: 'text-tool-layout' }, editorPanel, sidePanel));
  updateStats();
  editor.focus();
  return () => debouncedStats.cancel();
}
