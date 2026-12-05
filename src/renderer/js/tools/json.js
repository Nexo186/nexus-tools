import { el, basename, formatBytes, debounce, copyText, clear } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { card, alertBox, emptyState } from '../components/ui.js';
import { toast, toastError } from '../components/toast.js';
import { unwrap, errorText } from '../bridge.js';
import { formatJson, minifyJson, parseJsonDetailed, highlightJson, compareJson } from '../../../shared/json-utils.mjs';

export const meta = {
  id: 'json',
  title: 'JSON Studio',
  description: 'Format, minify, validate and compare JSON with syntax highlighting and exact error locations. Files are read only when you choose them.',
  category: 'Developer Tools',
  categoryId: 'developer-tools',
  icon: 'json'
};

export async function render(container) {
  let currentFile = null;
  let compareMode = false;

  const input = el('textarea', {
    class: 'editor-textarea',
    spellcheck: false,
    placeholder: 'Paste JSON here, or open a .json file…',
    'aria-label': 'JSON input'
  });
  const secondInput = el('textarea', {
    class: 'editor-textarea',
    spellcheck: false,
    placeholder: 'Paste the second JSON document here to compare…',
    'aria-label': 'Second JSON document'
  });
  const output = el('pre', { class: 'editor-preview', 'aria-label': 'Highlighted JSON preview' });
  const status = el('div', { class: 'hint' });
  const errorHost = el('div');
  const compareHost = el('div');
  const compareActionsHost = el('div');
  const secondPanel = el('div', { class: 'editor-panel' },
    el('div', { class: 'editor-head' }, el('div', { class: 'editor-title' }, 'Compare with'), el('div', { class: 'editor-actions' })),
    secondInput
  );
  secondPanel.hidden = true;

  function updatePreview() {
    clear(errorHost);
    const source = input.value;
    if (!source.trim()) {
      output.textContent = '';
      output.dataset.empty = 'Highlighted JSON appears here.';
      status.textContent = 'Empty input';
      return;
    }
    const parsed = parseJsonDetailed(source);
    output.innerHTML = highlightJson(source);
    if (parsed.valid) {
      const pretty = JSON.stringify(parsed.value, null, 2);
      status.textContent = `Valid JSON · ${formatBytes(new TextEncoder().encode(source).length)} · ${source.split('\n').length} line${source.split('\n').length === 1 ? '' : 's'} · preview ${formatBytes(new TextEncoder().encode(pretty).length)} formatted`;
    } else {
      const error = parsed.error;
      const location = error.line ? `Line ${error.line}, column ${error.column}` : 'Unknown location';
      status.textContent = `Invalid JSON · ${location}`;
      errorHost.append(alertBox({
        title: location,
        message: error.message,
        variant: 'danger',
        details: error.position !== null && error.position !== undefined
          ? source.slice(Math.max(0, error.position - 60), error.position + 60)
          : null
      }));
    }
  }

  const debouncedPreview = debounce(updatePreview, 180);
  input.addEventListener('input', debouncedPreview);

  function setInput(text, filePath = null) {
    input.value = text;
    currentFile = filePath;
    updatePreview();
  }

  async function openFile() {
    try {
      const result = await unwrap(window.nexus.dialogs.openFile({ kind: 'json', title: 'Open JSON file' }));
      if (result.canceled || !result.file) return;
      const file = await unwrap(window.nexus.files.readText(result.file));
      setInput(file.text, file.path);
      toast(`Opened ${file.fileName}`, { type: 'success' });
    } catch (error) {
      toastError(error, 'Could not open JSON');
    }
  }

  async function saveFile() {
    try {
      const saved = await unwrap(window.nexus.dialogs.saveFile({
        defaultName: currentFile ? basename(currentFile) : 'document.json',
        content: input.value,
        kind: 'json',
        title: 'Save JSON'
      }));
      if (!saved.canceled) toast(`Saved ${basename(saved.file)}`, { type: 'success' });
    } catch (error) {
      toastError(error, 'Could not save JSON');
    }
  }

  function applyTransform(fn, label) {
    try {
      input.value = fn(input.value);
      updatePreview();
      toast(`${label} applied.`, { type: 'success' });
    } catch (error) {
      toastError(error, label);
    }
  }

  function compare() {
    clear(compareHost);
    try {
      const result = compareJson(input.value, secondInput.value);
      if (result.equal) {
        compareHost.append(alertBox({ title: 'Documents are equal', message: 'The two JSON values are structurally identical.', variant: 'success' }));
        return;
      }
      compareHost.append(el('div', { class: 'hint', style: { marginBottom: '7px' } }, `${result.changes.length} difference${result.changes.length === 1 ? '' : 's'}`));
      const list = el('div', { class: 'diff-list' });
      for (const change of result.changes) {
        list.append(el('div', { class: `diff-row diff-${change.type}` },
          el('div', { class: 'diff-path' }, change.path),
          el('div', { class: 'diff-values' }, `${change.left} → ${change.right}`)
        ));
      }
      compareHost.append(list);
    } catch (error) {
      compareHost.append(alertBox({ title: 'Cannot compare', message: error.message, variant: 'danger' }));
    }
  }

  const formatButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('code', 14), 'Format');
  formatButton.addEventListener('click', () => applyTransform((value) => formatJson(value), 'Format'));
  const minifyButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('compress', 14), 'Minify');
  minifyButton.addEventListener('click', () => applyTransform((value) => minifyJson(value), 'Minify'));
  const validateButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('check', 14), 'Validate');
  validateButton.addEventListener('click', () => {
    const parsed = parseJsonDetailed(input.value);
    if (parsed.valid) toast('JSON is valid.', { type: 'success' });
    else {
      const location = parsed.error.line ? `line ${parsed.error.line}, column ${parsed.error.column}` : 'unknown location';
      toast(`${parsed.error.message} (${location})`, { type: 'error', title: 'Invalid JSON' });
    }
    updatePreview();
  });
  const compareButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('split', 14), 'Compare');
  const runCompare = el('button', { class: 'btn btn-primary btn-sm', type: 'button' }, 'Compare documents');
  runCompare.addEventListener('click', compare);
  function updateCompareMode() {
    secondPanel.hidden = !compareMode;
    compareButton.classList.toggle('btn-primary', compareMode);
    compareActionsHost.replaceChildren(...(compareMode ? [runCompare] : []));
    if (compareMode) {
      secondInput.focus();
      compareHost.replaceChildren();
    } else {
      clear(compareHost);
    }
  }
  compareButton.addEventListener('click', () => {
    compareMode = !compareMode;
    updateCompareMode();
  });
  const copyButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('copy', 14), 'Copy output');
  copyButton.addEventListener('click', async () => {
    try {
      const parsed = parseJsonDetailed(input.value);
      await copyText(parsed.valid ? JSON.stringify(parsed.value, null, 2) : input.value);
      toast('Copied to clipboard.', { type: 'success' });
    } catch (error) {
      toastError(error);
    }
  });
  const openButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('folder', 14), 'Open');
  openButton.addEventListener('click', openFile);
  const saveButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('save', 14), 'Save');
  saveButton.addEventListener('click', saveFile);
  const clearButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('broom', 14), 'Clear');
  clearButton.addEventListener('click', () => {
    setInput('');
    secondInput.value = '';
    clear(compareHost);
    input.focus();
  });
  const editorPanel = el('section', { class: 'editor-panel' },
    el('div', { class: 'editor-head' },
      el('div', { class: 'editor-title' }, 'Editor'),
      el('div', { class: 'editor-actions' }, openButton, saveButton, clearButton)
    ),
    input,
    el('div', { style: { padding: '9px 11px', borderTop: '1px solid var(--border-soft)' } }, status, errorHost)
  );

  const previewPanel = el('section', { class: 'editor-panel' },
    el('div', { class: 'editor-head' },
      el('div', { class: 'editor-title' }, 'Highlighted preview'),
      el('div', { class: 'editor-actions' }, copyButton)
    ),
    output
  );

  const toolbar = el('div', { class: 'btn-group' }, formatButton, minifyButton, validateButton, compareButton);

  container.append(
    card({
      title: 'JSON workspace',
      subtitle: currentFile ? currentFile : 'Nothing is uploaded. The preview is generated locally.',
      actions: [toolbar],
      body: el('div', { class: 'stack' },
        el('div', { class: 'json-layout' }, editorPanel, previewPanel),
        secondPanel,
        compareActionsHost,
        compareHost
      )
    }),
    card({
      title: 'What is preserved',
      body: el('div', { class: 'stack' },
        alertBox({ title: 'Structural comparison', message: 'Compare reports added, removed and changed values by path. Object key order does not matter.', variant: 'info' }),
        alertBox({ title: 'Local only', message: 'JSON is parsed in the app. Files are read from disk only after you choose them.', variant: 'info' })
      )
    })
  );

  updatePreview();
}
