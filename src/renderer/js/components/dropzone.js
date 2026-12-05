import { el, extensionOf, basename } from './dom.js';
import { icon } from './icons.js';
import { unwrap } from '../bridge.js';
import { toast, toastError } from './toast.js';

const ACCEPT_MAP = {
  documents: ['txt', 'md', 'html', 'htm', 'docx', 'pdf', 'rtf', 'odt', 'csv', 'json'],
  images: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'tif', 'tiff', 'gif', 'avif'],
  pdf: ['pdf']
};

export function createDropZone({
  title = 'Drop files here',
  text = 'or click to browse',
  iconName = 'upload',
  accept = null,
  multiple = true,
  onBrowse = null,
  onPaths = null
}) {
  const zone = el('div', {
    class: 'drop-zone',
    tabindex: '0',
    role: 'button',
    'aria-label': `${title}. ${text}`
  },
    el('div', { class: 'drop-zone-icon' }, icon(iconName, 22)),
    el('div', { class: 'drop-zone-title' }, title),
    el('div', { class: 'drop-zone-text' }, text)
  );

  const browse = () => onBrowse?.();
  zone.addEventListener('click', browse);
  zone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      browse();
    }
  });

  const allowed = accept ? ACCEPT_MAP[accept] || accept : null;
  let dragDepth = 0;
  zone.addEventListener('dragenter', (event) => {
    event.preventDefault();
    dragDepth += 1;
    zone.classList.add('dragover');
  });
  zone.addEventListener('dragover', (event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  zone.addEventListener('dragleave', (event) => {
    event.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) zone.classList.remove('dragover');
  });
  zone.addEventListener('drop', async (event) => {
    event.preventDefault();
    dragDepth = 0;
    zone.classList.remove('dragover');
    const files = [...(event.dataTransfer?.files || [])];
    if (!files.length) return;
    const limited = multiple ? files : files.slice(0, 1);
    let accepted = limited;
    if (allowed) {
      accepted = limited.filter((file) => allowed.includes(extensionOf(file.name)));
      const rejected = limited.filter((file) => !accepted.includes(file));
      if (rejected.length) {
        toast(`${rejected.map((file) => file.name).join(', ')} ${rejected.length === 1 ? 'is' : 'are'} not a supported file type here.`, { type: 'warning' });
      }
    }
    const paths = accepted.map((file) => window.nexus.files.pathForFile(file)).filter(Boolean);
    if (!paths.length) {
      toast('The dropped item has no accessible file path.', { type: 'error' });
      return;
    }
    try {
      const result = await unwrap(window.nexus.files.authorizeDropped(paths));
      await onPaths?.(result.paths);
    } catch (error) {
      toastError(error, 'Could not add dropped files');
    }
  });

  return zone;
}

export function fileItem(filePath, { meta = '', onRemove = null, actions = [] } = {}) {
  const ext = extensionOf(filePath);
  return el('li', { class: 'file-item' },
    el('span', { class: 'file-icon' }, (ext || 'file').slice(0, 4)),
    el('div', { class: 'file-copy' },
      el('div', { class: 'file-name', title: filePath }, basename(filePath)),
      meta ? el('div', { class: 'file-meta' }, meta) : null
    ),
    ...actions,
    onRemove ? el('button', {
      class: 'file-remove',
      type: 'button',
      'aria-label': `Remove ${basename(filePath)}`,
      title: 'Remove',
      onclick: onRemove
    }, icon('close', 14)) : null
  );
}

export function fileList(paths, options = {}) {
  const list = el('ul', { class: 'file-list' });
  for (const filePath of paths) list.append(fileItem(filePath, typeof options === 'function' ? options(filePath) : options));
  return list;
}
