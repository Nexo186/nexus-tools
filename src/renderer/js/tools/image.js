import { el, basename, formatBytes, formatDuration, uid, clear, pathToFileUrl } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { card, field, select, checkbox, alertBox, emptyState } from '../components/ui.js';
import { createDropZone, fileList } from '../components/dropzone.js';
import { folderPicker } from '../components/folder-picker.js';
import { createProgress } from '../components/progress.js';
import { confirmDialog } from '../components/dialog.js';
import { toast, toastError } from '../components/toast.js';
import { unwrap, errorText } from '../bridge.js';
import { state } from '../state.js';

export const meta = {
  id: 'image',
  title: 'Image Toolkit',
  description: 'Convert, resize, compress, rotate and crop images in batches. Supports PNG, JPEG, WebP and BMP output with explicit quality controls.',
  category: 'Image Tools',
  categoryId: 'image-tools',
  icon: 'image'
};

const OPERATIONS = [
  { id: 'convert', label: 'Convert', icon: 'convert' },
  { id: 'resize', label: 'Resize', icon: 'resize' },
  { id: 'compress', label: 'Compress', icon: 'compress' },
  { id: 'rotate', label: 'Rotate', icon: 'rotate' },
  { id: 'crop', label: 'Crop', icon: 'crop' }
];

const FORMAT_OPTIONS = [
  { value: 'png', label: 'PNG' },
  { value: 'jpeg', label: 'JPEG' },
  { value: 'webp', label: 'WebP' },
  { value: 'bmp', label: 'BMP' }
];

export async function render(container) {
  let files = [];
  let outputDir = state.settings.lastOutputDir || '';
  let operation = 'convert';
  let running = false;
  let jobId = null;
  let unsubscribe = null;
  let progress = null;
  let statusRows = new Map();
  let overwrite = false;
  let keepMetadata = Boolean(state.settings.advanced?.keepMetadata);
  let previewUrl = null;

  const fileContainer = el('div', { class: 'stack' });
  const previewHost = el('div', { class: 'image-preview' });
  const controlsHost = el('div', { class: 'stack' });
  const progressHost = el('div');
  const statusHost = el('div', { class: 'result-list' });
  statusHost.hidden = true;
  const resultHost = el('div', { class: 'result-list' });
  const resultCard = card({ title: 'Batch results', subtitle: 'Input and output sizes are shown for every file.', body: resultHost });
  resultCard.hidden = true;

  const outputPicker = folderPicker({
    value: outputDir,
    placeholder: 'No output folder selected',
    onChoose: async () => {
      try {
        const result = await unwrap(window.nexus.dialogs.openDirectory({
          title: 'Choose image output folder',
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
  const metadataCheck = checkbox('Keep image metadata (EXIF, color profile)', keepMetadata);
  metadataCheck.input.addEventListener('change', async () => {
    keepMetadata = metadataCheck.input.checked;
    try {
      await state.updateSettings({ advanced: { ...state.settings.advanced, keepMetadata } });
    } catch (error) {
      toastError(error);
    }
  });

  const runButton = el('button', { class: 'btn btn-primary btn-lg btn-block', type: 'button' }, icon('play', 15), 'Process images');
  const cancelButton = el('button', { class: 'btn btn-danger btn-block', type: 'button' }, icon('close', 15), 'Cancel');
  cancelButton.hidden = true;

  const dropZone = createDropZone({
    title: 'Drop images here',
    text: 'PNG, JPEG, WebP, BMP, TIFF, GIF or AVIF · batch supported',
    accept: 'images',
    onBrowse: async () => {
      try {
        const result = await unwrap(window.nexus.dialogs.openFiles({ kind: 'images', title: 'Choose images' }));
        if (!result.canceled) await addFiles(result.files);
      } catch (error) {
        toastError(error, 'Could not open images');
      }
    },
    onPaths: addFiles
  });

  const chooseButton = el('button', { class: 'btn', type: 'button' }, icon('plus', 14), 'Choose images');
  chooseButton.addEventListener('click', () => dropZone.click());

  function renderPreview() {
    previewHost.replaceChildren();
    if (!files.length) {
      previewHost.append(el('div', { class: 'image-preview-empty' }, 'The first selected image is previewed here.'));
      return;
    }
    const img = el('img', { alt: `Preview of ${basename(files[0])}`, src: pathToFileUrl(files[0]) });
    img.addEventListener('error', () => {
      previewHost.replaceChildren(el('div', { class: 'image-preview-empty' }, 'Preview unavailable for this format. The file can still be processed.'));
    });
    previewHost.append(img);
  }

  function renderFiles() {
    clear(fileContainer);
    if (!files.length) {
      fileContainer.append(emptyState({ iconName: 'image', title: 'No images selected', text: 'Drop images above or choose files. Processing is local and batched.' }));
      renderPreview();
      return;
    }
    fileContainer.append(fileList(files, (filePath) => ({
      meta: 'Ready to process',
      onRemove: () => {
        if (running) return;
        files = files.filter((file) => file !== filePath);
        renderFiles();
      }
    })));
    renderPreview();
  }

  async function addFiles(paths) {
    if (running || !paths || !paths.length) return;
    files = [...new Set([...files, ...paths])];
    renderFiles();
  }

  function setRunning(next) {
    running = next;
    runButton.disabled = next;
    chooseButton.disabled = next;
    cancelButton.hidden = !next;
    dropZone.style.pointerEvents = next ? 'none' : '';
    dropZone.style.opacity = next ? '0.55' : '';
    for (const button of operationButtons.querySelectorAll('button')) button.disabled = next;
  }

  let outputFormatSelect;
  let qualityInput;
  let qualityValue;

  function formatControl({ includeKeep = false } = {}) {
    const options = [...FORMAT_OPTIONS];
    if (includeKeep) options.unshift({ value: '', label: 'Keep original format' });
    outputFormatSelect = select(options, { value: includeKeep ? '' : state.settings.images?.format || 'png' });
    outputFormatSelect.addEventListener('change', async () => {
      if (!outputFormatSelect.value) return;
      try {
        await state.updateSettings({ images: { ...state.settings.images, format: outputFormatSelect.value } });
      } catch (error) {
        toastError(error);
      }
    });
    return field('Output format', outputFormatSelect);
  }

  function qualityControl() {
    qualityInput = el('input', { class: 'input', type: 'range', min: '1', max: '100', value: String(state.settings.images?.quality || 82) });
    qualityValue = el('span', { class: 'hint' }, `${qualityInput.value}%`);
    qualityInput.addEventListener('input', () => {
      qualityValue.textContent = `${qualityInput.value}%`;
    });
    qualityInput.addEventListener('change', async () => {
      try {
        await state.updateSettings({ images: { ...state.settings.images, quality: Number(qualityInput.value) } });
      } catch (error) {
        toastError(error);
      }
    });
    return field('Quality', el('div', { class: 'stack' }, qualityInput, qualityValue), 'Used for JPEG and WebP. For PNG this controls compression effort.');
  }

  function renderControls() {
    clear(controlsHost);
    if (operation === 'convert') {
      controlsHost.append(formatControl(), qualityControl());
    } else if (operation === 'resize') {
      controlsHost.append(
        el('div', { class: 'field-row' },
          field('Width (px)', el('input', { class: 'input', type: 'number', min: '1', max: '30000', placeholder: 'Auto', id: 'img-width' })),
          field('Height (px)', el('input', { class: 'input', type: 'number', min: '1', max: '30000', placeholder: 'Auto', id: 'img-height' }))
        ),
        field('Fit', select([
          { value: 'inside', label: 'Inside (keep aspect ratio)' },
          { value: 'cover', label: 'Cover (fill, crop edges)' },
          { value: 'contain', label: 'Contain (letterbox)' },
          { value: 'fill', label: 'Fill (stretch)' }
        ], { id: 'img-fit' })),
        checkbox('Do not enlarge smaller images', false, { id: 'img-no-enlarge' }).element,
        formatControl(),
        qualityControl()
      );
    } else if (operation === 'compress') {
      controlsHost.append(formatControl({ includeKeep: true }), qualityControl());
    } else if (operation === 'rotate') {
      controlsHost.append(
        field('Angle', select([
          { value: '90', label: '90° clockwise' },
          { value: '180', label: '180°' },
          { value: '270', label: '270° clockwise' },
          { value: '45', label: '45°' },
          { value: '315', label: '-45°' }
        ], { id: 'img-angle' })),
        field('Background', el('input', { class: 'input', type: 'color', value: '#000000', id: 'img-background' }), 'Used to fill corners when rotating by non-right angles.'),
        formatControl()
      );
    } else if (operation === 'crop') {
      controlsHost.append(
        el('div', { class: 'field-row' },
          field('Left', el('input', { class: 'input', type: 'number', min: '0', value: '0', id: 'img-left' })),
          field('Top', el('input', { class: 'input', type: 'number', min: '0', value: '0', id: 'img-top' }))
        ),
        el('div', { class: 'field-row' },
          field('Width', el('input', { class: 'input', type: 'number', min: '1', placeholder: 'px', id: 'img-crop-width' })),
          field('Height', el('input', { class: 'input', type: 'number', min: '1', placeholder: 'px', id: 'img-crop-height' }))
        ),
        formatControl(),
        qualityControl()
      );
    }
    controlsHost.append(el('div', { class: 'field' }, el('span', { class: 'label' }, 'Output folder'), outputPicker.element));
    controlsHost.append(overwriteCheck.element, metadataCheck.element);
    controlsHost.append(runButton, cancelButton);
  }

  function collectOptions() {
    const value = (selector) => controlsHost.querySelector(selector)?.value;
    const checked = (selector) => Boolean(controlsHost.querySelector(selector)?.checked);
    const base = {
      outputFormat: outputFormatSelect?.value || undefined,
      quality: qualityInput ? Number(qualityInput.value) : undefined
    };
    if (operation === 'resize') {
      return {
        ...base,
        width: Number(value('#img-width')) || undefined,
        height: Number(value('#img-height')) || undefined,
        fit: value('#img-fit'),
        withoutEnlargement: checked('#img-no-enlarge')
      };
    }
    if (operation === 'rotate') {
      return { ...base, angle: Number(value('#img-angle')), background: value('#img-background') };
    }
    if (operation === 'crop') {
      return {
        ...base,
        left: Number(value('#img-left')) || 0,
        top: Number(value('#img-top')) || 0,
        width: Number(value('#img-crop-width')) || undefined,
        height: Number(value('#img-crop-height')) || undefined
      };
    }
    return base;
  }

  const operationButtons = el('div', { class: 'pdf-ops' },
    ...OPERATIONS.map((op) => {
      const button = el('button', { class: `pdf-op ${op.id === operation ? 'active' : ''}`, type: 'button', 'data-op': op.id },
        el('span', { class: 'pdf-op-icon' }, icon(op.icon, 18)),
        op.label
      );
      button.addEventListener('click', () => {
        if (running || operation === op.id) return;
        operation = op.id;
        for (const other of operationButtons.querySelectorAll('button')) other.classList.toggle('active', other.dataset.op === operation);
        renderControls();
      });
      return button;
    })
  );

  runButton.addEventListener('click', async () => {
    if (running) return;
    if (!files.length) {
      toast('Select at least one image.', { type: 'warning' });
      return;
    }
    if (!outputDir) {
      toast('Choose an output folder.', { type: 'warning' });
      return;
    }
    if (overwrite) {
      const confirmed = await confirmDialog({
        title: 'Overwrite existing files?',
        message: 'Existing outputs with the same names may be replaced. Source images are never modified.',
        confirmLabel: 'Overwrite',
        danger: true
      });
      if (!confirmed) return;
    }

    clear(statusHost);
    statusRows = new Map();
    statusHost.hidden = false;
    for (const filePath of files) {
      const badgeNode = el('span', { class: 'badge badge-neutral' }, 'Queued');
      const message = el('div', { class: 'result-meta' });
      const row = el('div', { class: 'result-item' }, icon('clock', 15),
        el('div', { class: 'result-copy' },
          el('div', { class: 'result-name', title: filePath }, basename(filePath)),
          message
        ),
        badgeNode
      );
      statusHost.append(row);
      statusRows.set(filePath, { row, badge: badgeNode, message });
    }
    progress = createProgress({ label: 'Preparing…', value: 0, total: files.length });
    progressHost.replaceChildren(progress.element);
    clear(resultHost);
    resultCard.hidden = true;
    setRunning(true);
    jobId = uid();
    unsubscribe = state.on('job-progress', (event) => {
      if (!event || event.jobId !== jobId || event.kind !== 'image') return;
      if (event.type === 'file') {
        const row = statusRows.get(event.inputPath);
        if (row) {
          const map = {
            started: ['Processing', 'badge-accent'],
            success: ['Done', 'badge-success'],
            error: ['Failed', 'badge-danger'],
            cancelled: ['Cancelled', 'badge-warning']
          };
          const [label, cls] = map[event.status] || ['Working', 'badge-neutral'];
          row.badge.className = `badge ${cls}`;
          row.badge.textContent = label;
          row.message.textContent = event.status === 'success'
            ? `${event.result.outputWidth}×${event.result.outputHeight} · ${formatBytes(event.result.inputBytes)} → ${formatBytes(event.result.outputBytes)}`
            : event.status === 'error' ? event.error?.message || 'Processing failed.' : '';
        }
        progress?.update(event.index + 1, event.total, `Processing ${basename(event.inputPath)}`);
      } else if (event.type === 'done') {
        progress?.update(event.total, event.total, 'Finished');
      }
    });

    try {
      const result = await unwrap(window.nexus.images.run({
        jobId,
        files,
        outputDir,
        operation,
        options: collectOptions(),
        overwrite,
        keepMetadata
      }));
      progress?.update(files.length, files.length, 'Finished');
      renderResults(result);
      const summary = result.summary || {};
      if (summary.failed) toast(`${summary.succeeded || 0} processed, ${summary.failed} failed.`, { type: 'warning' });
      else if (summary.cancelled) toast('Image processing cancelled.', { type: 'warning' });
      else toast(`${summary.succeeded || 0} image${summary.succeeded === 1 ? '' : 's'} processed.`, { type: 'success' });
    } catch (error) {
      toastError(error, 'Image processing failed');
      resultHost.append(alertBox({ title: 'Could not start', message: errorText(error), variant: 'danger' }));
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
      await unwrap(window.nexus.images.cancel(jobId));
    } catch (error) {
      toastError(error);
    } finally {
      cancelButton.disabled = false;
      cancelButton.replaceChildren(icon('close', 15), document.createTextNode('Cancel'));
    }
  });

  function renderResults(result) {
    clear(resultHost);
    resultCard.hidden = false;
    const successes = (result.results || []).filter((item) => item.status === 'success');
    if (successes.length) {
      const openFolder = el('button', { class: 'btn btn-sm', type: 'button' }, icon('folder', 14), 'Open output folder');
      openFolder.addEventListener('click', async () => {
        try {
          await unwrap(window.nexus.shell.openPath(outputDir));
        } catch (error) {
          toastError(error);
        }
      });
      resultHost.append(el('div', { class: 'row-between' },
        el('div', { class: 'hint' }, `${successes.length} output${successes.length === 1 ? '' : 's'} · ${result.sizes?.input || ''} → ${result.sizes?.output || ''}`),
        openFolder
      ));
    }
    for (const item of result.results || []) {
      if (item.status === 'success') {
        const show = el('button', { class: 'icon-button', type: 'button', title: 'Show in folder', 'aria-label': 'Show in folder' }, icon('folder', 15));
        show.addEventListener('click', async () => {
          try {
            await unwrap(window.nexus.shell.showItemInFolder(item.outputPath));
          } catch (error) {
            toastError(error);
          }
        });
        resultHost.append(el('div', { class: 'result-item success' },
          icon('check', 15),
          el('div', { class: 'result-copy' },
            el('div', { class: 'result-name', title: item.outputPath }, basename(item.outputPath)),
            el('div', { class: 'result-meta' },
              `${item.inputWidth}×${item.inputHeight} → ${item.outputWidth}×${item.outputHeight} · ${formatBytes(item.inputBytes)} → ${formatBytes(item.outputBytes)} · ${formatDuration(item.durationMs)}`
            )
          ),
          el('div', { class: 'result-actions' }, show)
        ));
      } else {
        resultHost.append(el('div', { class: `result-item ${item.status === 'cancelled' ? 'cancelled' : 'error'}` },
          icon('alert', 15),
          el('div', { class: 'result-copy' },
            el('div', { class: 'result-name', title: item.inputPath }, basename(item.inputPath)),
            el('div', { class: 'result-meta' }, item.error ? `${item.error.code || 'ERROR'} · ${item.error.message}` : 'Not processed.')
          )
        ));
      }
    }
  }

  const mainColumn = el('div', { class: 'stack' },
    card({
      title: 'Images',
      subtitle: 'Files you select or drop only. Batch processing applies one operation to every image.',
      actions: [chooseButton],
      body: el('div', { class: 'stack' }, dropZone, fileContainer)
    }),
    card({ title: 'Operation', body: el('div', { class: 'stack' }, operationButtons, controlsHost) }),
    card({ title: 'Progress', body: el('div', { class: 'stack' }, progressHost, statusHost) }),
    resultCard
  );
  const sideColumn = el('div', { class: 'stack' },
    card({ title: 'Preview', subtitle: 'Preview of the first selected image.', body: previewHost }),
    card({
      title: 'Safety',
      body: el('div', { class: 'stack' },
        alertBox({ title: 'Sources are read-only', message: 'Outputs are new files. Existing files are renamed unless you explicitly confirm overwrite.', variant: 'info' }),
        alertBox({ title: 'BMP support', message: 'BMP is encoded by the built-in codec, so it works on every platform without extra system libraries.', variant: 'info' })
      )
    })
  );

  container.append(el('div', { class: 'image-layout' }, mainColumn, sideColumn));
  renderFiles();
  renderControls();

  return () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (unsubscribe) unsubscribe();
    if (running && jobId) window.nexus.images.cancel(jobId).catch(() => {});
  };
}
