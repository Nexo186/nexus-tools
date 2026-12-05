import { el, basename, formatBytes, debounce, clear } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { card, field, select, checkbox, alertBox, emptyState, badge } from '../components/ui.js';
import { folderPicker } from '../components/folder-picker.js';
import { confirmDialog } from '../components/dialog.js';
import { toast, toastError } from '../components/toast.js';
import { unwrap, errorText } from '../bridge.js';
import { state } from '../state.js';

export const meta = {
  id: 'renamer',
  title: 'Bulk File Renamer',
  description: 'Preview and apply find/replace, prefixes, numbering, dates and extension changes. Conflicts are detected before anything moves, and the last rename can be undone safely.',
  category: 'File Tools',
  categoryId: 'file-tools',
  icon: 'replace'
};

const DEFAULT_RULES = {
  find: '',
  replace: '',
  useRegex: false,
  caseSensitive: false,
  prefix: '',
  suffix: '',
  caseMode: 'none',
  numbering: { enabled: false, start: 1, padding: 3, position: 'suffix' },
  date: { enabled: false, format: 'YYYY-MM-DD', position: 'prefix' },
  extension: { enabled: false, value: '' }
};

function rulesFromForm(form) {
  const value = (name) => form.querySelector(`[data-rule="${name}"]`)?.value ?? '';
  const checked = (name) => Boolean(form.querySelector(`[data-rule="${name}"]`)?.checked);
  return {
    find: value('find'),
    replace: value('replace'),
    useRegex: checked('useRegex'),
    caseSensitive: checked('caseSensitive'),
    prefix: value('prefix'),
    suffix: value('suffix'),
    caseMode: value('caseMode'),
    numbering: {
      enabled: checked('numberingEnabled'),
      start: Number(value('numberingStart')) || 1,
      padding: Number(value('numberingPadding')) || 1,
      position: value('numberingPosition')
    },
    date: {
      enabled: checked('dateEnabled'),
      format: value('dateFormat') || 'YYYY-MM-DD',
      position: value('datePosition')
    },
    extension: {
      enabled: checked('extensionEnabled'),
      value: value('extensionValue')
    }
  };
}

export async function render(container) {
  let folder = '';
  let scan = null;
  let selected = new Set();
  let filterText = '';
  let plan = null;
  let undo = { available: false, manifest: null, conflicts: [] };
  let busy = false;
  let previewToken = 0;

  const folderHost = el('div');
  const fileHost = el('div', { class: 'stack' });
  const rulesHost = el('div', { class: 'stack' });
  const previewHost = el('div');
  const undoHost = el('div');
  const applyButton = el('button', { class: 'btn btn-primary', type: 'button' }, icon('check', 15), 'Apply renames');
  applyButton.disabled = true;
  const previewButton = el('button', { class: 'btn', type: 'button' }, icon('eye', 15), 'Preview');

  const picker = folderPicker({
    value: folder,
    placeholder: 'No folder selected',
    onChoose: async () => {
      try {
        const result = await unwrap(window.nexus.dialogs.openDirectory({ title: 'Choose a folder to rename files in' }));
        if (result.canceled) return;
        folder = result.directory;
        picker.setValue(folder);
        await state.updateSettings({ rename: { ...state.settings.rename, lastFolder: folder } });
        await loadFolder();
      } catch (error) {
        toastError(error, 'Could not open folder');
      }
    }
  });
  folderHost.append(picker.element);

  async function loadFolder() {
    if (!folder) return;
    busy = true;
    try {
      scan = await unwrap(window.nexus.rename.scan(folder));
      selected = new Set(scan.files.map((file) => file.name));
      plan = null;
      renderFiles();
      renderPreview();
      schedulePreview();
    } catch (error) {
      toastError(error, 'Could not read folder');
      scan = null;
      selected.clear();
      renderFiles();
    } finally {
      busy = false;
    }
  }

  function visibleFiles() {
    if (!scan) return [];
    const query = filterText.trim().toLowerCase();
    if (!query) return scan.files;
    return scan.files.filter((file) => file.name.toLowerCase().includes(query));
  }

  const filterInput = el('input', { class: 'input', placeholder: 'Filter files by name…', 'aria-label': 'Filter files' });
  filterInput.addEventListener('input', () => {
    filterText = filterInput.value;
    renderFiles();
  });
  const selectAllButton = el('button', { class: 'btn btn-sm', type: 'button' }, 'Select visible');
  const selectNoneButton = el('button', { class: 'btn btn-sm', type: 'button' }, 'Clear');
  selectAllButton.addEventListener('click', () => {
    for (const file of visibleFiles()) selected.add(file.name);
    renderFiles();
    schedulePreview();
  });
  selectNoneButton.addEventListener('click', () => {
    selected.clear();
    renderFiles();
    schedulePreview();
  });

  function renderFiles() {
    clear(fileHost);
    if (!scan) {
      fileHost.append(emptyState({ iconName: 'folder', title: 'No folder selected', text: 'Choose a folder. NEXUS reads only that folder’s immediate files, never your home directory.' }));
      return;
    }
    if (!scan.files.length) {
      fileHost.append(emptyState({ iconName: 'file', title: 'This folder has no files', text: 'Choose a different folder.' }));
      return;
    }
    const files = visibleFiles();
    const list = el('div', { class: 'file-check-list' });
    for (const file of files) {
      const check = el('input', { type: 'checkbox', checked: selected.has(file.name), 'aria-label': `Select ${file.name}` });
      check.addEventListener('change', () => {
        if (check.checked) selected.add(file.name);
        else selected.delete(file.name);
        schedulePreview();
      });
      list.append(el('label', { class: 'file-check' },
        check,
        el('span', { class: 'file-check-name', title: file.name }, file.name),
        el('span', { class: 'file-check-size' }, formatBytes(file.size))
      ));
    }
    if (!files.length) list.append(el('div', { class: 'empty-state', style: { minHeight: '90px', border: '0' } }, 'No files match the filter.'));
    fileHost.append(
      el('div', { class: 'row-between' },
        el('div', { class: 'hint' }, `${selected.size} of ${scan.files.length} selected`),
        el('div', { class: 'btn-group' }, selectAllButton, selectNoneButton)
      ),
      filterInput,
      list
    );
  }

  function ruleBlock(title, children, toggle = null) {
    const head = el('div', { class: 'rule-block-head' }, el('div', { class: 'rule-block-title' }, title));
    if (toggle) head.append(toggle);
    return el('div', { class: 'rule-block' }, head, el('div', { class: 'stack' }, ...children));
  }

  function buildRules() {
    clear(rulesHost);
    const find = el('input', { class: 'input', placeholder: 'Find text', dataset: { rule: 'find' } });
    const replace = el('input', { class: 'input', placeholder: 'Replace with', dataset: { rule: 'replace' } });
    const caseSensitive = checkbox('Case sensitive', false);
    caseSensitive.input.dataset.rule = 'caseSensitive';
    const useRegex = checkbox('Treat find as regular expression', false);
    useRegex.input.dataset.rule = 'useRegex';
    const prefix = el('input', { class: 'input', placeholder: 'Prefix', dataset: { rule: 'prefix' } });
    const suffix = el('input', { class: 'input', placeholder: 'Suffix', dataset: { rule: 'suffix' } });
    const caseMode = select([
      { value: 'none', label: 'Keep original case' },
      { value: 'lower', label: 'lowercase' },
      { value: 'upper', label: 'UPPERCASE' },
      { value: 'title', label: 'Title Case' }
    ], { dataset: { rule: 'caseMode' } });

    const numberingEnabled = el('input', { type: 'checkbox', role: 'switch' });
    numberingEnabled.dataset.rule = 'numberingEnabled';
    const numberingStart = el('input', { class: 'input', type: 'number', min: '0', value: '1', dataset: { rule: 'numberingStart' } });
    const numberingPadding = el('input', { class: 'input', type: 'number', min: '1', max: '12', value: '3', dataset: { rule: 'numberingPadding' } });
    const numberingPosition = select([{ value: 'suffix', label: 'Suffix' }, { value: 'prefix', label: 'Prefix' }], { dataset: { rule: 'numberingPosition' } });

    const dateEnabled = el('input', { type: 'checkbox', role: 'switch' });
    dateEnabled.dataset.rule = 'dateEnabled';
    const dateFormat = el('input', { class: 'input', value: 'YYYY-MM-DD', dataset: { rule: 'dateFormat' } });
    const datePosition = select([{ value: 'prefix', label: 'Prefix' }, { value: 'suffix', label: 'Suffix' }], { dataset: { rule: 'datePosition' } });

    const extensionEnabled = el('input', { type: 'checkbox', role: 'switch' });
    extensionEnabled.dataset.rule = 'extensionEnabled';
    const extensionValue = el('input', { class: 'input', placeholder: 'e.g. md (blank removes)', dataset: { rule: 'extensionValue' } });

    rulesHost.append(
      ruleBlock('Find & replace', [
        find,
        replace,
        el('div', { class: 'row' }, caseSensitive.element, useRegex.element)
      ]),
      ruleBlock('Affixes & case', [
        el('div', { class: 'field-row' }, prefix, suffix),
        el('div', { class: 'field' }, el('span', { class: 'label' }, 'Change case'), caseMode)
      ]),
      ruleBlock('Sequential numbering', [
        el('div', { class: 'field-row' },
          field('Start', numberingStart),
          field('Padding', numberingPadding),
          field('Position', numberingPosition)
        )
      ], numberingEnabled),
      ruleBlock('Date from modified time', [
        el('div', { class: 'field-row' },
          field('Format', dateFormat, 'Tokens: YYYY, MM, DD, HH, mm, ss'),
          field('Position', datePosition)
        )
      ], dateEnabled),
      ruleBlock('Extension', [
        field('New extension', extensionValue, 'Applies after all other rules. Blank removes the extension.')
      ], extensionEnabled)
    );

    rulesHost.addEventListener('input', schedulePreview);
    rulesHost.addEventListener('change', schedulePreview);
  }

  async function runPreview() {
    if (!folder || !scan || !selected.size) {
      plan = null;
      renderPreview();
      return;
    }
    const token = ++previewToken;
    try {
      const result = await unwrap(window.nexus.rename.preview({
        folder,
        fileNames: [...selected],
        rules: rulesFromForm(rulesHost)
      }));
      if (token !== previewToken) return;
      plan = result;
      renderPreview();
    } catch (error) {
      if (token !== previewToken) return;
      plan = null;
      renderPreview(errorText(error));
    }
  }

  const debouncedPreview = debounce(runPreview, 350);
  const schedulePreview = () => {
    applyButton.disabled = true;
    debouncedPreview();
  };
  schedulePreview.cancel = () => debouncedPreview.cancel();

  function statusBadge(status) {
    const map = {
      ok: ['Rename', 'accent'],
      unchanged: ['Unchanged', 'neutral'],
      conflict: ['Conflict', 'danger'],
      invalid: ['Invalid', 'warning']
    };
    const [label, variant] = map[status] || [status, 'neutral'];
    return badge(label, variant);
  }

  function renderPreview(error = null) {
    clear(previewHost);
    if (error) {
      previewHost.append(alertBox({ title: 'Preview failed', message: error, variant: 'danger' }));
      applyButton.disabled = true;
      return;
    }
    if (!plan) {
      previewHost.append(emptyState({ iconName: 'eye', title: 'No preview yet', text: 'Select files and adjust rules to see the exact rename plan.' }));
      applyButton.disabled = true;
      return;
    }
    const counts = plan.counts || {};
    previewHost.append(
      el('div', { class: 'row', style: { marginBottom: '10px' } },
        badge(`${counts.ok || 0} ready`, 'accent'),
        badge(`${counts.conflict || 0} conflicts`, counts.conflict ? 'danger' : 'neutral'),
        badge(`${counts.invalid || 0} invalid`, counts.invalid ? 'warning' : 'neutral'),
        badge(`${counts.unchanged || 0} unchanged`, 'neutral')
      ),
      el('div', { class: 'table-wrap' },
        el('table', { class: 'table rename-preview-table' },
          el('thead', {}, el('tr', {}, el('th', {}, 'From'), el('th', {}, 'To'), el('th', {}, 'Status'))),
          el('tbody', {}, ...plan.entries.slice(0, 300).map((entry) => el('tr', {},
            el('td', {}, el('span', { class: 'rename-from', title: entry.from }, entry.from)),
            el('td', {}, el('span', { class: 'rename-to', title: entry.to }, entry.to)),
            el('td', {}, statusBadge(entry.status), entry.reason ? el('div', { class: 'hint' }, entry.reason) : null)
          )))
        )
      ),
      plan.entries.length > 300 ? el('div', { class: 'hint', style: { marginTop: '6px' } }, `Showing the first 300 of ${plan.entries.length} entries.`) : null
    );
    applyButton.disabled = busy || !counts.ok;
  }

  applyButton.addEventListener('click', async () => {
    if (!plan || busy || !plan.counts?.ok) return;
    const skipped = (plan.counts.conflict || 0) + (plan.counts.invalid || 0);
    const confirmed = await confirmDialog({
      title: `Rename ${plan.counts.ok} file${plan.counts.ok === 1 ? '' : 's'}?`,
      message: skipped
        ? `${skipped} file${skipped === 1 ? ' is' : 's are'} skipped because of conflicts or invalid names. The last rename can be undone from this page.`
        : 'The rename plan is applied as one operation. The last rename can be undone from this page.',
      confirmLabel: 'Rename files',
      danger: false
    });
    if (!confirmed) return;
    busy = true;
    applyButton.disabled = true;
    try {
      const result = await unwrap(window.nexus.rename.apply({
        folder,
        fileNames: [...selected],
        rules: rulesFromForm(rulesHost),
        confirmed: true
      }));
      toast(`${result.counts.renamed} file${result.counts.renamed === 1 ? '' : 's'} renamed.`, { type: 'success' });
      await loadFolder();
      await loadUndo();
    } catch (error) {
      toastError(error, 'Rename failed');
    } finally {
      busy = false;
      renderPreview();
    }
  });

  async function loadUndo() {
    try {
      undo = await unwrap(window.nexus.rename.undoStatus());
    } catch {
      undo = { available: false, manifest: null, conflicts: [] };
    }
    renderUndo();
  }

  function renderUndo() {
    clear(undoHost);
    if (!undo.manifest) {
      undoHost.append(el('div', { class: 'hint' }, 'No rename has been applied yet.'));
      return;
    }
    const undoButton = el('button', { class: 'btn btn-danger', type: 'button' }, icon('undo', 15), 'Undo last rename');
    undoButton.disabled = !undo.available;
    undoButton.addEventListener('click', async () => {
      const confirmed = await confirmDialog({
        title: 'Undo the last rename?',
        message: `${undo.manifest.entries.length} file${undo.manifest.entries.length === 1 ? '' : 's'} will be renamed back to their original names.`,
        confirmLabel: 'Undo rename',
        danger: true
      });
      if (!confirmed) return;
      try {
        await unwrap(window.nexus.rename.undo({}));
        toast('Rename undone.', { type: 'success' });
        await loadUndo();
        if (folder) await loadFolder();
      } catch (error) {
        if (error.code === 'PATH_NOT_AUTHORIZED') {
          try {
            const result = await unwrap(window.nexus.dialogs.openDirectory({
              title: 'Select the folder to undo',
              defaultPath: undo.manifest.folder
            }));
            if (result.canceled) return;
            await unwrap(window.nexus.rename.undo({ folder: result.directory }));
            toast('Rename undone.', { type: 'success' });
            await loadUndo();
            if (folder) await loadFolder();
          } catch (inner) {
            toastError(inner, 'Undo failed');
          }
        } else {
          toastError(error, 'Undo failed');
        }
      }
    });
    undoHost.append(
      el('div', { class: 'stack' },
        el('div', { class: 'hint' }, `${undo.manifest.entries.length} file${undo.manifest.entries.length === 1 ? '' : 's'} renamed in ${basename(undo.manifest.folder)}`),
        el('div', { class: 'hint mono' }, new Date(undo.manifest.createdAt).toLocaleString()),
        undo.available ? null : alertBox({ title: 'Undo unavailable', message: undo.conflicts.join(' · ') || 'The files changed since the rename.', variant: 'warning' }),
        undoButton
      )
    );
  }

  buildRules();
  renderFiles();
  renderPreview();
  renderUndo();
  await loadUndo();

  previewButton.addEventListener('click', runPreview);

  const folderCard = card({
    title: 'Folder',
    subtitle: 'Only immediate files in this folder are listed. Subfolders are never scanned.',
    body: el('div', { class: 'stack' }, folderHost, fileHost)
  });
  const rulesCard = card({
    title: 'Rename rules',
    subtitle: 'Rules run in this order: find/replace → case → affixes → numbering → date → extension.',
    actions: [previewButton],
    body: rulesHost
  });
  const previewCard = card({
    title: 'Preview',
    subtitle: 'Nothing moves until you apply. Conflicts are blocked.',
    actions: [applyButton],
    body: previewHost
  });
  const undoCard = card({ title: 'Undo', subtitle: 'Only the most recent rename is kept for undo.', body: undoHost });

  container.append(el('div', { class: 'stack' }, folderCard, el('div', { class: 'renamer-layout' }, el('div', { class: 'stack' }, rulesCard), el('div', { class: 'stack' }, previewCard, undoCard))));
  return () => schedulePreview.cancel();
}
