import { el, copyText } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { card, alertBox, badge } from '../components/ui.js';
import { toast, toastError } from '../components/toast.js';
import { unwrap } from '../bridge.js';
import { state } from '../state.js';

export const meta = {
  id: 'system',
  title: 'System Check',
  description: 'Inspect the runtime and optional external engines. Nothing is scanned or changed; this page only reports what is available.',
  category: 'System Utilities',
  categoryId: 'system-utilities',
  icon: 'system'
};

export async function render(container) {
  const infoHost = el('div', { class: 'system-grid' });
  const depsHost = el('div', { class: 'dep-list' });
  const summaryHost = el('div');
  let info = null;
  let deps = null;

  const refreshButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('refresh', 14), 'Check again');
  const copyButton = el('button', { class: 'btn btn-sm', type: 'button' }, icon('copy', 14), 'Copy diagnostics');

  async function load() {
    refreshButton.disabled = true;
    try {
      info = await unwrap(window.nexus.app.info());
      deps = await state.refreshDependencies();
      renderInfo();
      renderDeps();
    } catch (error) {
      toastError(error, 'Could not read system information');
    } finally {
      refreshButton.disabled = false;
    }
  }

  function renderInfo() {
    if (!info) return;
    infoHost.replaceChildren(...[
      ['Application', `${info.name} ${info.version}`],
      ['Platform', `${info.platform} · ${info.arch}`],
      ['Electron', info.electron],
      ['Chromium', info.chrome],
      ['Node.js', info.node],
      ['Network', 'Not required for normal operation']
    ].map(([label, value]) => el('div', { class: 'system-item' },
      el('div', { class: 'system-label' }, label),
      el('div', { class: 'system-value' }, value)
    )));
  }

  function renderDeps() {
    depsHost.replaceChildren();
    summaryHost.replaceChildren();
    if (!deps) return;
    const available = deps.engines.filter((engine) => engine.available).length;
    summaryHost.append(el('div', { class: 'row' },
      badge(`${available} optional engine${available === 1 ? '' : 's'} available`, available ? 'success' : 'neutral'),
      badge(`Node ${deps.node}`, 'neutral')
    ));
    for (const engine of deps.engines) {
      depsHost.append(el('div', { class: 'dep-item' },
        el('span', { class: `dep-dot ${engine.available ? 'ok' : 'missing'}` }),
        el('div', { class: 'dep-copy' },
          el('div', { class: 'dep-name' }, `${engine.label} ${engine.available ? '· available' : '· not installed'}`),
          el('div', { class: 'dep-note' }, engine.purpose),
          engine.available
            ? el('div', { class: 'dep-install' }, engine.location)
            : el('div', { class: 'dep-install' }, engine.install)
        )
      ));
    }
    depsHost.append(alertBox({
      title: 'Optional, not required',
      message: 'The built-in converter and all file tools work without these engines. External engines only add extra conversion fidelity.',
      variant: 'info'
    }));
  }

  refreshButton.addEventListener('click', load);
  copyButton.addEventListener('click', async () => {
    if (!info || !deps) return;
    const lines = [
      `NEXUS Tools ${info.version}`,
      `Platform: ${info.platform} ${info.arch}`,
      `Electron ${info.electron}, Chromium ${info.chrome}, Node ${info.node}`,
      ...deps.engines.map((engine) => `${engine.label}: ${engine.available ? engine.location : 'not installed'}`)
    ];
    await copyText(lines.join('\n'));
    toast('Diagnostics copied.', { type: 'success' });
  });

  container.append(
    card({
      title: 'Runtime',
      subtitle: 'The environment this window is running in.',
      actions: [copyButton],
      body: infoHost
    }),
    card({
      title: 'External conversion engines',
      subtitle: 'Detected from PATH when you ask. No files are read to detect them.',
      actions: [refreshButton],
      body: el('div', { class: 'stack' }, summaryHost, depsHost)
    }),
    card({
      title: 'Privacy & safety',
      body: el('div', { class: 'stack' },
        alertBox({ title: 'No background scanning', message: 'NEXUS Tools only reads files and folders you select in a dialog or drop onto a tool.', variant: 'success' }),
        alertBox({ title: 'Local processing', message: 'Files are not uploaded. The app does not require an account or an internet connection for normal operation.', variant: 'success' }),
        alertBox({ title: 'Dependency scripts', message: 'Use install.bat on Windows or ./install.sh on Linux/macOS. The same check is available with npm run check-deps.', variant: 'info' })
      )
    })
  );

  await load();
}
