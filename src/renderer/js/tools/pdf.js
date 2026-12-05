import { el, basename, formatBytes, formatDuration, clear, copyText } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { card, field, select, checkbox, alertBox, emptyState, badge } from '../components/ui.js';
import { createDropZone, fileList } from '../components/dropzone.js';
import { folderPicker } from '../components/folder-picker.js';
import { confirmDialog } from '../components/dialog.js';
import { toast, toastError } from '../components/toast.js';
import { unwrap, errorText } from '../bridge.js';
import { state } from '../state.js';

export const meta = {
  id: 'pdf',
  title: 'PDF Workshop',
  description: 'Merge, split, extract, rotate, reorder, delete, compress, watermark and extract text from PDFs. Input PDFs are never modified.',
  category: 'PDF Tools',
  categoryId: 'pdf-tools',
  icon: 'pdf'
};

const OPERATIONS = [
  { id: 'merge', label: 'Merge', icon: 'merge' },
  { id: 'split', label: 'Split', icon: 'split' },
  { id: 'extract', label: 'Extract pages', icon: 'extract' },
  { id: 'rotate', label: 'Rotate', icon: 'rotate' },
  { id: 'reorder', label: 'Reorder', icon: 'reorder' },
  { id: 'delete', label: 'Delete pages', icon: 'trash' },
  { id: 'compress', label: 'Compress', icon: 'compress' },
  { id: 'watermark', label: 'Watermark', icon: 'watermark' },
  { id: 'extract-text', label: 'Extract text', icon: 'text' }
];

function base64ToBlobUrl(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
}

export async function render(container) {
  let inputs = [];
  let outputDir = state.settings.lastOutputDir || '';
  let operation = state.settings.pdf?.lastOperation || 'merge';
  let inspectData = null;
  let previewUrl = null;
  let running = false;
  let overwrite = false;
  let extractedText = '';
  let extractedFilePath = null;

  const fileContainer = el('div', { class: 'stack' });
  const previewHost = el('div');
  const infoHost = el('div');
  const controlsHost = el('div', { class: 'stack' });
  const resultsHost = el('div', { class: 'result-list' });
  const resultsCard = card({ title: 'Output', subtitle: 'New files are written to the output folder.', body: resultsHost });
  resultsCard.hidden = true;
  const textResultHost = el('div');
  textResultHost.hidden = true;

  const outputPicker = folderPicker({
    value: outputDir,
    placeholder: 'No output folder selected',
    onChoose: async () => {
      try {
        const result = await unwrap(window.nexus.dialogs.openDirectory({
          title: 'Choose PDF output folder',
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

  const overwriteCheck = checkbox('Overwrite existing output files (asks first)', overwrite);
  overwriteCheck.input.addEventListener('change', () => {
    overwrite = overwriteCheck.input.checked;
  });

  const runButton = el('button', { class: 'btn btn-primary btn-lg btn-block', type: 'button' }, icon('play', 15), 'Run PDF operation');
  const spinnerHost = el('span');

  function setRunning(next) {
    running = next;
    runButton.disabled = next;
    chooseButton.disabled = next;
    dropZone.style.pointerEvents = next ? 'none' : '';
    dropZone.style.opacity = next ? '0.55' : '';
    overwriteCheck.input.disabled = next;
    for (const button of operationButtons.querySelectorAll('button')) button.disabled = next;
    if (next) runButton.replaceChildren(el('span', { class: 'spinner' }), document.createTextNode('Processing…'));
    else runButton.replaceChildren(icon('play', 15), document.createTextNode('Run PDF operation'));
  }

  const dropZone = createDropZone({
    title: 'Drop PDF files here',
    text: 'Merge accepts several PDFs. Other operations use the first selected PDF.',
    accept: 'pdf',
    multiple: true,
    onBrowse: async () => {
      try {
        const result = await unwrap(window.nexus.dialogs.openFiles({ kind: 'pdf', title: 'Choose PDF files' }));
        if (!result.canceled) await addFiles(result.files);
      } catch (error) {
        toastError(error, 'Could not open PDFs');
      }
    },
    onPaths: addFiles
  });

  const chooseButton = el('button', { class: 'btn', type: 'button' }, icon('plus', 14), 'Choose PDFs');
  chooseButton.addEventListener('click', () => dropZone.click());

  async function addFiles(paths) {
    if (running || !paths || !paths.length) return;
    if (operation === 'merge') {
      inputs = [...new Set([...inputs, ...paths])];
    } else {
      inputs = [paths[0]];
    }
    renderFiles();
    await inspectFirst();
  }

  function renderFiles() {
    clear(fileContainer);
    if (!inputs.length) {
      fileContainer.append(emptyState({ iconName: 'pdf', title: 'No PDF selected', text: 'Drop a PDF above or choose one. Nothing is scanned automatically.' }));
      return;
    }
    fileContainer.append(fileList(inputs, (filePath) => ({
      meta: operation === 'merge' ? 'Part of merge (in list order)' : 'Active PDF',
      onRemove: () => {
        if (running) return;
        if (operation === 'merge') inputs = inputs.filter((file) => file !== filePath);
        else inputs = [];
        renderFiles();
        inspectFirst();
      }
    })));
  }

  function clearPreview() {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }
  }

  async function inspectFirst() {
    clearPreview();
    inspectData = null;
    clear(infoHost);
    clear(previewHost);
    if (!inputs.length) {
      previewHost.append(el('div', { class: 'pdf-preview-empty' }, 'Select a PDF to see a preview and page information.'));
      renderControls();
      return;
    }
    previewHost.append(el('div', { class: 'pdf-preview-empty' }, 'Reading PDF…'));
    try {
      const data = await unwrap(window.nexus.pdf.inspect(inputs[0]));
      inspectData = data;
      renderInfo();
      if (data.previewBase64) {
        previewUrl = base64ToBlobUrl(data.previewBase64);
        const embed = el('embed', { class: 'pdf-preview', type: 'application/pdf', src: previewUrl, title: `Preview of ${data.fileName}` });
        clear(previewHost);
        previewHost.append(embed);
      } else {
        clear(previewHost);
        previewHost.append(el('div', { class: 'pdf-preview-empty' }, 'Preview is unavailable for this file size. Page information is still shown below.'));
      }
    } catch (error) {
      clear(previewHost);
      previewHost.append(alertBox({ title: 'Could not read PDF', message: errorText(error), variant: 'danger' }));
    }
    renderControls();
  }

  function renderInfo() {
    clear(infoHost);
    if (!inspectData) return;
    infoHost.append(
      el('div', { class: 'row', style: { marginTop: '8px' } },
        badge(`${inspectData.pageCount} page${inspectData.pageCount === 1 ? '' : 's'}`, 'accent'),
        badge(formatBytes(inspectData.fileSize), 'neutral'),
        inspectData.title ? badge(inspectData.title.slice(0, 60), 'violet') : null
      ),
      el('div', { class: 'page-chip-list', style: { marginTop: '8px' } },
        ...inspectData.pages.slice(0, 100).map((page) => el('span', { class: 'page-chip' }, `p${page.index}`, ` ${Math.round(page.width)}×${Math.round(page.height)}`))
      )
    );
  }

  async function chooseOutput() {
    outputPicker.element.querySelector('button')?.click();
  }

  function renderControls() {
    clear(controlsHost);
    const pageCount = inspectData?.pageCount || 0;
    if (operation === 'merge') {
      controlsHost.append(alertBox({
        title: 'Merge order',
        message: inputs.length < 2 ? 'Select at least two PDFs. They are merged in the order shown above.' : `${inputs.length} PDFs will be merged in the order shown above.`,
        variant: inputs.length < 2 ? 'warning' : 'info'
      }));
    } else if (operation === 'split') {
      controlsHost.append(field('Page ranges (optional)', el('input', {
        class: 'input',
        placeholder: `e.g. 1-3, 5, 8-10 · blank splits every page (1-${pageCount || '?'})`,
        id: 'pdf-split-ranges'
      }), 'Each comma-separated range becomes its own PDF.'));
    } else if (operation === 'extract') {
      controlsHost.append(field('Pages to extract', el('input', {
        class: 'input',
        placeholder: `e.g. 1-3, 5 (of ${pageCount || '?'})`,
        id: 'pdf-pages'
      }), 'One PDF is created with the selected pages in the order entered.'));
    } else if (operation === 'rotate') {
      controlsHost.append(
        field('Pages (blank = all)', el('input', { class: 'input', placeholder: `e.g. 1-2, 4 (of ${pageCount || '?'})`, id: 'pdf-pages' })),
        field('Rotation', select([
          { value: '90', label: '90° clockwise' },
          { value: '180', label: '180°' },
          { value: '270', label: '270° clockwise' }
        ], { id: 'pdf-angle' }))
      );
    } else if (operation === 'reorder') {
      const defaultOrder = pageCount ? Array.from({ length: pageCount }, (_, index) => index + 1).join(',') : '';
      controlsHost.append(field('New page order', el('input', {
        class: 'input',
        value: defaultOrder,
        placeholder: `e.g. 3,1,2 (must include 1-${pageCount || '?'})`,
        id: 'pdf-order'
      }), 'Every page must appear exactly once.'), el('div', { class: 'btn-group' },
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          onclick: () => {
            const input = controlsHost.querySelector('#pdf-order');
            if (input && pageCount) input.value = Array.from({ length: pageCount }, (_, index) => pageCount - index).join(',');
          }
        }, icon('reorder', 14), 'Reverse order')
      ));
    } else if (operation === 'delete') {
      controlsHost.append(field('Pages to delete', el('input', {
        class: 'input',
        placeholder: `e.g. 2, 5-7 (of ${pageCount || '?'})`,
        id: 'pdf-pages'
      }), 'At least one page must remain.'));
    } else if (operation === 'compress') {
      const removeMetadata = checkbox('Remove document metadata (title, author, subject)');
      removeMetadata.input.id = 'pdf-remove-metadata';
      controlsHost.append(alertBox({
        title: 'Best-effort compression',
        message: 'The PDF is rewritten with object streams. Image-heavy PDFs may not shrink much; the result size is always reported.',
        variant: 'info'
      }), removeMetadata.element);
    } else if (operation === 'watermark') {
      const opacity = el('input', { class: 'input', type: 'range', min: '5', max: '100', value: '25', id: 'pdf-opacity' });
      const opacityValue = el('span', { class: 'hint' }, '25%');
      opacity.addEventListener('input', () => {
        opacityValue.textContent = `${opacity.value}%`;
      });
      controlsHost.append(
        field('Watermark text', el('input', { class: 'input', maxlength: '200', placeholder: 'CONFIDENTIAL', id: 'pdf-watermark-text' })),
        el('div', { class: 'field-row' },
          field('Font size', el('input', { class: 'input', type: 'number', min: '8', max: '200', value: '48', id: 'pdf-font-size' })),
          field('Angle', select([{ value: '45', label: '45°' }, { value: '0', label: 'Horizontal' }, { value: '-45', label: '-45°' }], { id: 'pdf-watermark-angle' })),
          field('Color', el('input', { class: 'input', type: 'color', value: '#6b7280', id: 'pdf-watermark-color' }))
        ),
        field('Opacity', el('div', { class: 'stack' }, opacity, opacityValue))
      );
    } else if (operation === 'extract-text') {
      controlsHost.append(alertBox({
        title: 'Text extraction',
        message: 'Selectable text is extracted from the first PDF. Scanned pages without a text layer cannot be extracted without OCR.',
        variant: 'info'
      }));
    }

    if (operation !== 'merge' && inputs.length > 1) {
      controlsHost.append(alertBox({
        title: 'Only the first PDF is used',
        message: 'This operation works on one PDF at a time. Remove the others or switch to Merge.',
        variant: 'warning'
      }));
    }
    controlsHost.append(el('div', { class: 'field' }, el('span', { class: 'label' }, 'Output folder'), outputPicker.element));
    controlsHost.append(overwriteCheck.element);
    controlsHost.append(runButton);
  }

  const operationButtons = el('div', { class: 'pdf-ops' },
    ...OPERATIONS.map((op) => {
      const button = el('button', { class: `pdf-op ${op.id === operation ? 'active' : ''}`, type: 'button', 'data-op': op.id },
        el('span', { class: 'pdf-op-icon' }, icon(op.icon, 18)),
        op.label
      );
      button.addEventListener('click', async () => {
        if (running || operation === op.id) return;
        operation = op.id;
        if (operation !== 'merge' && inputs.length > 1) inputs = inputs.slice(0, 1);
        for (const other of operationButtons.querySelectorAll('button')) other.classList.toggle('active', other.dataset.op === operation);
        renderFiles();
        renderControls();
        try {
          await state.updateSettings({ pdf: { ...state.settings.pdf, lastOperation: operation } });
        } catch (error) {
          toastError(error);
        }
      });
      return button;
    })
  );

  function collectOptions() {
    const value = (selector) => controlsHost.querySelector(selector)?.value;
    if (operation === 'split') return { ranges: value('#pdf-split-ranges')?.trim() || '' };
    if (operation === 'extract') return { pages: value('#pdf-pages')?.trim() || '' };
    if (operation === 'rotate') return { pages: value('#pdf-pages')?.trim() || '', angle: Number(value('#pdf-angle')) };
    if (operation === 'reorder') return { order: value('#pdf-order')?.trim() || '' };
    if (operation === 'delete') return { pages: value('#pdf-pages')?.trim() || '' };
    if (operation === 'compress') return { removeMetadata: Boolean(controlsHost.querySelector('#pdf-remove-metadata')?.checked) };
    if (operation === 'watermark') {
      return {
        text: value('#pdf-watermark-text')?.trim() || '',
        fontSize: Number(value('#pdf-font-size')) || 48,
        opacity: (Number(value('#pdf-opacity')) || 25) / 100,
        angle: Number(value('#pdf-watermark-angle')) || 45,
        color: value('#pdf-watermark-color') || '#6b7280'
      };
    }
    return {};
  }

  runButton.addEventListener('click', async () => {
    if (running) return;
    if (!inputs.length) {
      toast('Select a PDF first.', { type: 'warning' });
      return;
    }
    if (!outputDir) {
      toast('Choose an output folder first.', { type: 'warning' });
      return;
    }
    if (overwrite) {
      const confirmed = await confirmDialog({
        title: 'Overwrite existing files?',
        message: 'Existing output files with matching names may be replaced. Input PDFs are never modified.',
        confirmLabel: 'Overwrite',
        danger: true
      });
      if (!confirmed) return;
    }
    const options = collectOptions();
    if (operation === 'merge' && inputs.length < 2) {
      toast('Select at least two PDFs to merge.', { type: 'warning' });
      return;
    }
    if (operation === 'extract' && !options.pages) {
      toast('Enter page numbers to extract.', { type: 'warning' });
      return;
    }
    if (operation === 'delete' && !options.pages) {
      toast('Enter page numbers to delete.', { type: 'warning' });
      return;
    }
    if (operation === 'reorder' && !options.order) {
      toast('Enter the new page order.', { type: 'warning' });
      return;
    }
    if (operation === 'watermark' && !options.text) {
      toast('Enter watermark text.', { type: 'warning' });
      return;
    }

    setRunning(true);
    extractedText = '';
    extractedFilePath = null;
    clear(resultsHost);
    resultsCard.hidden = true;
    textResultHost.hidden = true;
    clear(textResultHost);
    try {
      const result = await unwrap(window.nexus.pdf.run({ inputs, outputDir, operation, options, overwrite }));
      resultsCard.hidden = false;
      const openFolder = el('button', { class: 'btn btn-sm', type: 'button' }, icon('folder', 14), 'Open output folder');
      openFolder.addEventListener('click', async () => {
        try {
          await unwrap(window.nexus.shell.openPath(outputDir));
        } catch (error) {
          toastError(error);
        }
      });
      resultsHost.append(el('div', { class: 'row-between' },
        el('div', { class: 'hint' }, `${result.outputs.length} output${result.outputs.length === 1 ? '' : 's'} · ${formatDuration(result.durationMs)}`),
        openFolder
      ));
      for (const output of result.outputs) {
        const show = el('button', { class: 'icon-button', type: 'button', title: 'Show in folder', 'aria-label': 'Show in folder' }, icon('folder', 15));
        show.addEventListener('click', async () => {
          try {
            await unwrap(window.nexus.shell.showItemInFolder(output.outputPath));
          } catch (error) {
            toastError(error);
          }
        });
        resultsHost.append(el('div', { class: 'result-item success' },
          icon('check', 15),
          el('div', { class: 'result-copy' },
            el('div', { class: 'result-name', title: output.outputPath }, basename(output.outputPath)),
            el('div', { class: 'result-meta' },
              `${output.pageCount ? `${output.pageCount} page${output.pageCount === 1 ? '' : 's'} · ` : ''}${formatBytes(output.bytes)}${output.originalBytes ? ` (was ${formatBytes(output.originalBytes)})` : ''}${output.engine ? ` · ${output.engine}` : ''}`
            )
          ),
          el('div', { class: 'result-actions' }, show)
        ));
        if (output.text) {
          extractedText = output.text;
          extractedFilePath = output.outputPath;
        }
      }
      for (const warning of result.warnings || []) {
        resultsHost.append(alertBox({ title: 'Note', message: warning, variant: 'warning' }));
      }
      if (extractedText) {
        textResultHost.hidden = false;
        const fullText = async () => {
          if (!extractedFilePath) return extractedText;
          const file = await unwrap(window.nexus.files.readText(extractedFilePath));
          return file.text;
        };
        const copyButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('copy', 14), 'Copy');
        copyButton.addEventListener('click', async () => {
          try {
            await copyText(await fullText());
            toast('Extracted text copied.', { type: 'success' });
          } catch (error) {
            toastError(error);
          }
        });
        const saveButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('save', 14), 'Save as…');
        saveButton.addEventListener('click', async () => {
          try {
            const content = await fullText();
            const saved = await unwrap(window.nexus.dialogs.saveFile({
              defaultName: `${basename(inputs[0]).replace(/\.[^.]+$/, '')}.txt`,
              content,
              kind: 'text',
              title: 'Save extracted text'
            }));
            if (!saved.canceled) toast(`Saved ${basename(saved.file)}`, { type: 'success' });
          } catch (error) {
            toastError(error);
          }
        });
        textResultHost.append(card({
          title: 'Extracted text',
          subtitle: 'Preview is limited to 2 MB in the app; the saved text file contains the full result.',
          actions: [copyButton, saveButton],
          body: el('pre', { class: 'extracted-text' }, extractedText)
        }));
      }
      toast(result.summary || 'PDF operation complete.', { type: 'success' });
    } catch (error) {
      resultsCard.hidden = false;
      resultsHost.append(alertBox({ title: 'PDF operation failed', message: errorText(error), variant: 'danger' }));
      toastError(error, 'PDF operation failed');
    } finally {
      setRunning(false);
    }
  });

  const mainColumn = el('div', { class: 'stack' },
    card({
      title: 'PDF files',
      subtitle: 'Merge uses every selected PDF in list order. Other tools use the first file.',
      actions: [chooseButton],
      body: el('div', { class: 'stack' }, dropZone, fileContainer)
    }),
    card({ title: 'Operation', body: el('div', { class: 'stack' }, operationButtons, controlsHost) }),
    resultsCard,
    textResultHost
  );

  const sideColumn = el('div', { class: 'stack' },
    card({ title: 'Preview', subtitle: 'A read-only preview of the first selected PDF.', body: el('div', { class: 'stack' }, previewHost, infoHost) })
  );

  container.append(el('div', { class: 'pdf-layout' }, mainColumn, sideColumn));
  renderFiles();
  previewHost.append(el('div', { class: 'pdf-preview-empty' }, 'Select a PDF to see a preview and page information.'));
  renderControls();

  return () => {
    clearPreview();
  };
}
