import { el, basename, formatBytes, formatDuration, uid, clear } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { card, field, select, checkbox, alertBox, emptyState, badge } from '../components/ui.js';
import { createDropZone, fileList } from '../components/dropzone.js';
import { folderPicker, qualityBadge } from '../components/folder-picker.js';
import { createProgress } from '../components/progress.js';
import { confirmDialog } from '../components/dialog.js';
import { toast, toastError } from '../components/toast.js';
import { unwrap, errorText } from '../bridge.js';
import { state } from '../state.js';

export const meta = {
  id: 'converter',
  title: 'Universal File Converter',
  description: 'Convert documents between text, Markdown, HTML, Word, PDF, RTF, OpenDocument, CSV and JSON. Each conversion path is listed explicitly, with its limitations.',
  category: 'File Tools',
  categoryId: 'file-tools',
  icon: 'convert'
};

const FALLBACK_FORMATS = ['txt', 'md', 'html', 'docx', 'pdf', 'rtf', 'odt', 'csv', 'json'].map((id) => ({ id, label: id.toUpperCase() }));

function sourceName(formats, id) {
  return formats && formats[id] ? formats[id].label : String(id).toUpperCase();
}

export async function render(container) {
  let files = [];
  let outputDir = state.settings.lastOutputDir || '';
  let matrix = null;
  let formats = null;
  let engines = [];
  let running = false;
  let jobId = null;
  let unsubscribe = null;
  let currentProgress = null;
  let statusRows = new Map();
  let targetFormat = state.settings.converter?.outputFormat || 'txt';
  let preferExternal = Boolean(state.settings.converter?.preferExternalEngines);
  let overwrite = false;

  const fileContainer = el('div', { class: 'stack' });
  const resultContainer = el('div', { class: 'result-list' });
  const resultCard = card({
    title: 'Results',
    subtitle: 'Converted files appear here. Originals are never modified.',
    body: resultContainer
  });
  resultCard.hidden = true;

  const progressHolder = el('div');
  const runStatus = el('div', { class: 'result-list' });
  runStatus.hidden = true;

  const formatSelect = select(FALLBACK_FORMATS.map((format) => ({ value: format.id, label: format.label })), {
    value: targetFormat,
    'aria-label': 'Output format'
  });

  const outputPicker = folderPicker({
    value: outputDir,
    placeholder: 'No output folder selected',
    onChoose: async () => {
      try {
        const result = await unwrap(window.nexus.dialogs.openDirectory({
          title: 'Choose output folder',
          defaultPath: outputDir || state.settings.lastOutputDir || undefined
        }));
        if (result.canceled) return;
        outputDir = result.directory;
        outputPicker.setValue(outputDir);
        await state.updateSettings({ lastOutputDir: outputDir });
      } catch (error) {
        toastError(error, 'Could not select output folder');
      }
    }
  });

  const preferExternalCheck = checkbox('Prefer external engines when available', preferExternal);
  preferExternalCheck.input.addEventListener('change', async () => {
    preferExternal = preferExternalCheck.input.checked;
    try {
      await state.updateSettings({ converter: { ...state.settings.converter, preferExternalEngines: preferExternal } });
      renderCapabilities();
    } catch (error) {
      toastError(error);
    }
  });

  const overwriteCheck = checkbox('Overwrite existing output files (asks first)', overwrite);
  overwriteCheck.input.addEventListener('change', () => {
    overwrite = overwriteCheck.input.checked;
  });

  const convertButton = el('button', { class: 'btn btn-primary btn-lg btn-block', type: 'button' }, icon('play', 15), 'Convert files');
  const cancelButton = el('button', { class: 'btn btn-danger btn-block', type: 'button' }, icon('close', 15), 'Cancel');
  cancelButton.hidden = true;
  const clearButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('broom', 14), 'Clear');
  clearButton.addEventListener('click', () => {
    if (running) return;
    files = [];
    renderFiles();
    clear(resultContainer);
    resultCard.hidden = true;
    progressHolder.replaceChildren();
    runStatus.replaceChildren();
    runStatus.hidden = true;
  });

  const capabilityList = el('div', { class: 'capability-list' });
  const capabilitySummary = el('div', { class: 'hint' });
  const capabilityCard = card({
    title: 'Supported conversion paths',
    subtitle: 'Paths are explicit. A simplified result is labelled instead of being presented as lossless.',
    body: el('div', { class: 'stack' }, capabilitySummary, capabilityList)
  });

  function renderCapabilities() {
    clear(capabilityList);
    if (!matrix) {
      capabilitySummary.textContent = 'Loading conversion capabilities…';
      return;
    }
    const matches = [];
    for (const [from, list] of Object.entries(matrix)) {
      const options = list.filter((entry) => entry.to === targetFormat);
      if (!options.length) continue;
      const chosen = (preferExternal && options.find((entry) => entry.engine !== 'builtin')) || options.find((entry) => entry.engine === 'builtin') || options[0];
      matches.push({ from, chosen, options });
    }
    matches.sort((a, b) => a.from.localeCompare(b.from));
    capabilitySummary.textContent = matches.length
      ? `${matches.length} source format${matches.length === 1 ? '' : 's'} can produce ${sourceName(formats, targetFormat)}.`
      : `No supported source format can produce ${sourceName(formats, targetFormat)}.`;
    for (const { from, chosen, options } of matches) {
      const engineText = chosen.engine === 'builtin' ? 'Built-in' : chosen.engineLabel;
      const externalAvailable = options.some((entry) => entry.engine !== 'builtin');
      capabilityList.append(el('div', { class: 'capability-row', title: chosen.note },
        el('span', { class: 'capability-target' }, from.toUpperCase()),
        icon('arrowRight', 12),
        el('span', { class: 'capability-target' }, targetFormat.toUpperCase()),
        qualityBadge(chosen.quality),
        el('span', { class: 'badge badge-neutral' }, engineText),
        externalAvailable && chosen.engine === 'builtin' ? el('span', { class: 'hint' }, 'external available') : null
      ));
    }
  }

  function renderFiles() {
    clear(fileContainer);
    if (!files.length) {
      fileContainer.append(emptyState({
        iconName: 'file',
        title: 'No files selected',
        text: 'Drop documents above or use “Choose files”. Batch conversion is supported.'
      }));
      return;
    }
    fileContainer.append(fileList(files, (filePath) => ({
      meta: 'Ready to convert',
      onRemove: () => {
        if (running) return;
        files = files.filter((file) => file !== filePath);
        renderFiles();
      }
    })));
  }

  async function addFiles(paths) {
    if (running || !paths || !paths.length) return;
    const merged = [...files];
    for (const filePath of paths) if (!merged.includes(filePath)) merged.push(filePath);
    files = merged;
    renderFiles();
  }

  const dropZone = createDropZone({
    title: 'Drop documents here',
    text: 'TXT, Markdown, HTML, DOCX, PDF, RTF, ODT, CSV or JSON · batch supported',
    accept: 'documents',
    onBrowse: async () => {
      try {
        const result = await unwrap(window.nexus.dialogs.openFiles({ kind: 'documents', title: 'Choose documents to convert' }));
        if (!result.canceled) await addFiles(result.files);
      } catch (error) {
        toastError(error, 'Could not open files');
      }
    },
    onPaths: addFiles
  });

  const chooseButton = el('button', { class: 'btn', type: 'button' }, icon('plus', 14), 'Choose files');
  chooseButton.addEventListener('click', () => dropZone.click());

  function setRunning(next) {
    running = next;
    convertButton.disabled = next;
    chooseButton.disabled = next;
    dropZone.style.pointerEvents = next ? 'none' : '';
    dropZone.style.opacity = next ? '0.55' : '';
    cancelButton.hidden = !next;
    clearButton.disabled = next;
    formatSelect.disabled = next;
    overwriteCheck.input.disabled = next;
    preferExternalCheck.input.disabled = next;
  }

  function updateStatusRow(event) {
    const row = statusRows.get(event.inputPath);
    if (!row) return;
    const statusMap = {
      started: ['Converting', 'badge-accent'],
      success: ['Done', 'badge-success'],
      error: ['Failed', 'badge-danger'],
      cancelled: ['Cancelled', 'badge-warning']
    };
    const [label, badgeClass] = statusMap[event.status] || ['Working', 'badge-neutral'];
    row.badge.className = `badge ${badgeClass}`;
    row.badge.textContent = label;
    row.message.textContent = event.status === 'error' ? (event.error?.message || 'Conversion failed.') : event.status === 'success' ? basename(event.result?.outputPath || '') : '';
  }

  convertButton.addEventListener('click', async () => {
    if (running) return;
    if (!files.length) {
      toast('Add at least one file first.', { type: 'warning' });
      return;
    }
    if (!outputDir) {
      toast('Choose an output folder first.', { type: 'warning' });
      return;
    }
    if (overwrite) {
      const confirmed = await confirmDialog({
        title: 'Overwrite existing files?',
        message: 'Existing files with the same names may be replaced. The originals you selected are never modified, but other files in the output folder can be.',
        confirmLabel: 'Overwrite',
        danger: true
      });
      if (!confirmed) return;
    }

    clear(resultContainer);
    resultCard.hidden = true;
    clear(runStatus);
    statusRows = new Map();
    runStatus.hidden = false;
    for (const filePath of files) {
      const badgeNode = el('span', { class: 'badge badge-neutral' }, 'Queued');
      const message = el('div', { class: 'result-meta' });
      const row = el('div', { class: 'result-item' },
        icon('clock', 15),
        el('div', { class: 'result-copy' },
          el('div', { class: 'result-name', title: filePath }, basename(filePath)),
          message
        ),
        badgeNode
      );
      runStatus.append(row);
      statusRows.set(filePath, { row, badge: badgeNode, message });
    }

    currentProgress = createProgress({ label: 'Preparing…', value: 0, total: files.length });
    progressHolder.replaceChildren(currentProgress.element);
    setRunning(true);
    jobId = uid();
    unsubscribe = state.on('job-progress', (event) => {
      if (!event || event.jobId !== jobId || event.kind !== 'conversion') return;
      if (event.type === 'file') {
        updateStatusRow(event);
        currentProgress?.update(event.index + 1, event.total, `Converting ${basename(event.inputPath)}`);
      } else if (event.type === 'done') {
        currentProgress?.update(event.total, event.total, 'Finished');
      }
    });

    try {
      const result = await unwrap(window.nexus.conversion.run({
        jobId,
        files,
        outputDir,
        targetFormat,
        overwrite,
        preferExternal
      }));
      currentProgress?.update(files.length, files.length, 'Finished');
      renderResults(result.results || []);
      const summary = result.summary || {};
      if (summary.failed) toast(`${summary.succeeded || 0} converted, ${summary.failed} failed.`, { type: 'warning' });
      else if (summary.cancelled) toast('Conversion cancelled.', { type: 'warning' });
      else toast(`${summary.succeeded || 0} file${summary.succeeded === 1 ? '' : 's'} converted.`, { type: 'success' });
    } catch (error) {
      toastError(error, 'Conversion failed');
      clear(runStatus);
      resultContainer.append(alertBox({ title: 'Conversion could not start', message: errorText(error), variant: 'danger' }));
      resultCard.hidden = false;
    } finally {
      setRunning(false);
      if (unsubscribe) unsubscribe();
      unsubscribe = null;
      jobId = null;
    }
  });

  cancelButton.addEventListener('click', async () => {
    if (!jobId) return;
    cancelButton.disabled = true;
    cancelButton.textContent = 'Cancelling…';
    try {
      await unwrap(window.nexus.conversion.cancel(jobId));
    } catch (error) {
      toastError(error);
    } finally {
      cancelButton.disabled = false;
      cancelButton.replaceChildren(icon('close', 15), document.createTextNode('Cancel'));
    }
  });

  function renderResults(results) {
    clear(resultContainer);
    resultCard.hidden = false;
    const successes = results.filter((result) => result.status === 'success');
    if (successes.length) {
      const openFolder = el('button', { class: 'btn btn-sm', type: 'button' }, icon('folder', 14), 'Open output folder');
      openFolder.addEventListener('click', async () => {
        try {
          await unwrap(window.nexus.shell.openPath(outputDir));
        } catch (error) {
          toastError(error);
        }
      });
      resultContainer.append(el('div', { class: 'row-between' },
        el('div', { class: 'hint' }, `${successes.length} output${successes.length === 1 ? '' : 's'} written to ${outputDir}`),
        openFolder
      ));
    }
    for (const result of results) {
      const filePath = result.inputPath;
      if (result.status === 'success') {
        const warnings = result.warnings && result.warnings.length ? ` · ${result.warnings.join(' · ')}` : '';
        const open = el('button', {
          class: 'icon-button',
          type: 'button',
          title: 'Show output in folder',
          'aria-label': 'Show output in folder'
        }, icon('folder', 15));
        open.addEventListener('click', async () => {
          try {
            await unwrap(window.nexus.shell.showItemInFolder(result.outputPath));
          } catch (error) {
            toastError(error);
          }
        });
        resultContainer.append(el('div', { class: 'result-item success' },
          icon('check', 15),
          el('div', { class: 'result-copy' },
            el('div', { class: 'result-name', title: result.outputPath }, basename(result.outputPath)),
            el('div', { class: 'result-meta' },
              `${basename(filePath)} → ${result.targetFormat.toUpperCase()} · ${result.engine === 'builtin' ? 'Built-in' : result.engine} · ${formatBytes(result.outputBytes)} · ${formatDuration(result.durationMs)}${warnings}`
            )
          ),
          el('div', { class: 'result-actions' }, open)
        ));
      } else {
        resultContainer.append(el('div', { class: `result-item ${result.status === 'cancelled' ? 'cancelled' : 'error'}` },
          icon(result.status === 'cancelled' ? 'alert' : 'alert', 15),
          el('div', { class: 'result-copy' },
            el('div', { class: 'result-name', title: filePath }, basename(filePath)),
            el('div', { class: 'result-meta' }, result.error ? `${result.error.code || 'ERROR'} · ${result.error.message}` : 'Not processed.')
          )
        ));
      }
    }
  }

  formatSelect.addEventListener('change', async () => {
    targetFormat = formatSelect.value;
    renderCapabilities();
    try {
      await state.updateSettings({ converter: { ...state.settings.converter, outputFormat: targetFormat } });
    } catch (error) {
      toastError(error);
    }
  });

  const mainColumn = el('div', { class: 'converter-main' },
    card({
      title: 'Input files',
      subtitle: 'Only files you select or drop are read. Nothing is scanned automatically.',
      actions: [chooseButton],
      body: el('div', { class: 'stack' }, dropZone, fileContainer)
    }),
    card({
      title: 'Conversion progress',
      subtitle: 'You can cancel between files. Completed files stay in the output folder.',
      body: el('div', { class: 'stack' }, progressHolder, runStatus, el('div', { class: 'btn-group' }, convertButton, cancelButton))
    }),
    resultCard
  );

  const sideColumn = el('div', { class: 'converter-side' },
    card({
      title: 'Output',
      subtitle: 'Choose a target format and destination folder.',
      body: el('div', { class: 'stack' },
        field('Output format', formatSelect),
        el('div', { class: 'field' }, el('span', { class: 'label' }, 'Output folder'), outputPicker.element),
        preferExternalCheck.element,
        overwriteCheck.element,
        el('div', { class: 'alert alert-info' },
          el('span', { class: 'alert-icon' }, 'i'),
          el('div', {}, 'Original files are never deleted or modified. Existing outputs are renamed unless you explicitly choose to overwrite.')
        )
      ),
      footer: [el('div', { class: 'hint' }, 'Built-in conversions work offline. External engines only unlock extra fidelity.')]
    }),
    capabilityCard
  );

  container.append(el('div', { class: 'converter-layout' }, mainColumn, sideColumn));
  renderFiles();

  try {
    const data = await unwrap(window.nexus.conversion.matrix());
    matrix = data.matrix;
    formats = data.formats;
    engines = data.engines || [];
    const formatOptions = Object.values(formats).map((format) => ({ value: format.id, label: format.label }));
    formatSelect.replaceChildren(...formatOptions.map((format) => el('option', { value: format.value }, format.label)));
    if (!formats[targetFormat]) targetFormat = 'txt';
    formatSelect.value = targetFormat;
    renderCapabilities();
    if (engines.some((engine) => engine.available)) {
      preferExternalCheck.element.title = engines.filter((engine) => engine.available).map((engine) => engine.label).join(', ') + ' available';
    }
  } catch (error) {
    capabilitySummary.textContent = 'Could not load conversion capabilities.';
    capabilityList.append(alertBox({ title: 'Capability list unavailable', message: errorText(error), variant: 'warning' }));
  }

  return () => {
    if (unsubscribe) unsubscribe();
    if (running && jobId) {
      window.nexus.conversion.cancel(jobId).catch(() => {});
    }
  };
}
