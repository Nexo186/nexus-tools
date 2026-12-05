import { el } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { card, alertBox, badge } from '../components/ui.js';
import { unwrap } from '../bridge.js';
import { toastError } from '../components/toast.js';

export async function renderAbout(container) {
  let info = null;
  try {
    info = await unwrap(window.nexus.app.info());
  } catch (error) {
    toastError(error, 'Could not read app info');
  }

  const hero = el('section', { class: 'about-hero' },
    el('div', { class: 'about-mark', html: '<svg viewBox="0 0 32 32" width="38" height="38" fill="none"><path d="M7 25V7l18 18V7" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>' }),
    el('div', {},
      el('h1', { class: 'about-title' }, 'NEXUS Tools'),
      el('div', { class: 'about-tagline' }, 'A local-first toolbox for everyday files, documents, images and text.'),
      el('div', { class: 'row', style: { marginTop: '9px' } },
        badge(info ? `v${info.version}` : 'v1.0.0', 'accent'),
        badge('Offline', 'success'),
        badge('No account', 'neutral'),
        badge('Windows · Linux · macOS', 'violet')
      )
    )
  );

  const principles = el('div', { class: 'about-list' },
    aboutItem('shield', 'Private by design', 'No uploads, accounts or cloud processing. Files stay on this computer.'),
    aboutItem('folder', 'Explicit access', 'Only files and folders you select are read or written. No home-directory scanning.'),
    aboutItem('check', 'Working over looking', 'Each tool performs a real operation and validates its output before reporting success.'),
    aboutItem('code', 'Modular', 'Tool modules, conversion engines and renderer views are separated so new utilities can be added without rewrites.')
  );

  const shortcuts = el('div', { class: 'about-list' },
    shortcut('Ctrl K', 'Search tools'),
    shortcut('Ctrl ,', 'Open settings'),
    shortcut('Esc', 'Close search or dialog'),
    shortcut('Ctrl Enter', 'Submit focused form where supported')
  );

  const credits = [
    'Electron · Chromium · Node.js',
    'pdf-lib and PDF.js for PDF operations and text extraction',
    'Mammoth, docx, JSZip, markdown-it, Turndown and PDFKit for document conversion',
    'sharp for image processing; built-in BMP codec',
    'Zod for IPC validation',
    'Noto Sans by the Noto Project Authors, licensed under the SIL Open Font License'
  ];

  container.append(
    hero,
    card({ title: 'Principles', body: principles }),
    card({
      title: 'Architecture at a glance',
      body: el('div', { class: 'stack' },
        alertBox({ title: 'Main process', message: 'File dialogs, path authorization, conversion engines, PDF/image/rename services and IPC validation live in the Electron main process.', variant: 'info' }),
        alertBox({ title: 'Preload bridge', message: 'A narrow, explicit API is exposed with context isolation. Node integration is disabled in the renderer.', variant: 'info' }),
        alertBox({ title: 'Renderer', message: 'A dependency-free interface layer with tool modules, shared components and a small router.', variant: 'info' })
      )
    }),
    card({ title: 'Keyboard shortcuts', body: shortcuts }),
    card({
      title: 'Credits & licenses',
      body: el('div', { class: 'stack' },
        el('div', { class: 'about-list' }, ...credits.map((credit) => aboutItem('file', credit, ''))),
        el('div', { class: 'license-note' },
          'NEXUS Tools is provided under the MIT license. Third-party packages and fonts retain their own licenses; see their package license files and src/assets/fonts/OFL.txt. No third-party code or asset is downloaded at runtime.'
        )
      )
    })
  );
}

function aboutItem(iconName, title, text) {
  return el('div', { class: 'about-item' },
    el('span', { style: { color: 'var(--accent)', flex: 'none' } }, icon(iconName, 16)),
    el('div', {},
      el('div', { class: 'about-item-title' }, title),
      text ? el('div', { class: 'about-item-text' }, text) : null
    )
  );
}

function shortcut(keys, label) {
  return el('div', { class: 'about-item' },
    el('span', { class: 'kbd' }, keys),
    el('span', { class: 'about-item-title' }, label)
  );
}
