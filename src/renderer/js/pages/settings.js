import { el, clear } from '../components/dom.js';
import { icon } from '../components/icons.js';
import { card, alertBox, badge, switchRow } from '../components/ui.js';
import { folderPicker } from '../components/folder-picker.js';
import { toast, toastError } from '../components/toast.js';
import { unwrap } from '../bridge.js';
import { state } from '../state.js';

export function renderSettings(container) {
  let info = null;
  let deps = null;

  const themeSegmented = el('div', { class: 'segmented', role: 'group', 'aria-label': 'Theme' });
  function renderTheme() {
    clear(themeSegmented);
    for (const [value, label, iconName] of [['dark', 'Dark', 'moon'], ['light', 'Light', 'sun']]) {
      const button = el('button', { class: state.settings.theme === value ? 'active' : '', type: 'button', 'aria-pressed': String(state.settings.theme === value) }, icon(iconName, 13), label);
      button.addEventListener('click', async () => {
        try {
          await state.updateSettings({ theme: value });
          renderTheme();
          toast(`${label} theme enabled.`, { type: 'success', duration: 1800 });
        } catch (error) {
          toastError(error);
        }
      });
      themeSegmented.append(button);
    }
  }

  const outputPicker = folderPicker({
    value: state.settings.lastOutputDir || '',
    placeholder: 'No preferred folder',
    onChoose: async () => {
      try {
        const result = await unwrap(window.nexus.dialogs.openDirectory({
          title: 'Choose preferred output folder',
          defaultPath: state.settings.lastOutputDir || undefined
        }));
        if (result.canceled) return;
        await state.updateSettings({ lastOutputDir: result.directory });
        outputPicker.setValue(result.directory);
        toast('Preferred output folder saved.', { type: 'success' });
      } catch (error) {
        toastError(error);
      }
    }
  });

  const keepMetadata = switchRow({
    title: 'Keep image metadata by default',
    description: 'EXIF and color profiles are stripped unless this is enabled.',
    checked: Boolean(state.settings.advanced?.keepMetadata),
    onChange: async (checked) => {
      try {
        await state.updateSettings({ advanced: { ...state.settings.advanced, keepMetadata: checked } });
        toast(checked ? 'Metadata will be kept.' : 'Metadata will be stripped.', { type: 'success', duration: 1800 });
      } catch (error) {
        toastError(error);
      }
    }
  });

  const clearRecents = el('button', { class: 'btn btn-sm', type: 'button' }, 'Clear recents');
  clearRecents.addEventListener('click', async () => {
    try {
      await state.updateSettings({ recentTools: [] });
      toast('Recent tools cleared.', { type: 'success' });
    } catch (error) {
      toastError(error);
    }
  });
  const clearFavorites = el('button', { class: 'btn btn-sm', type: 'button' }, 'Clear favorites');
  clearFavorites.addEventListener('click', async () => {
    try {
      await state.updateSettings({ favorites: [] });
      toast('Favorites cleared.', { type: 'success' });
    } catch (error) {
      toastError(error);
    }
  });

  const depsHost = el('div', { class: 'dep-list' });
  const depsSummary = el('div', { class: 'row' });
  const refreshDeps = el('button', { class: 'btn btn-sm', type: 'button' }, icon('refresh', 14), 'Refresh');
  refreshDeps.addEventListener('click', loadDeps);

  async function loadDeps() {
    refreshDeps.disabled = true;
    try {
      info = await unwrap(window.nexus.app.info());
      deps = await state.refreshDependencies();
      renderDeps();
    } catch (error) {
      toastError(error, 'Could not check dependencies');
    } finally {
      refreshDeps.disabled = false;
    }
  }

  function renderDeps() {
    clear(depsHost);
    clear(depsSummary);
    if (!deps) return;
    const available = deps.engines.filter((engine) => engine.available).length;
    depsSummary.append(badge(`${available} optional engine${available === 1 ? '' : 's'} available`, available ? 'success' : 'neutral'));
    for (const engine of deps.engines) {
      depsHost.append(el('div', { class: 'dep-item' },
        el('span', { class: `dep-dot ${engine.available ? 'ok' : 'missing'}` }),
        el('div', { class: 'dep-copy' },
          el('div', { class: 'dep-name' }, engine.label),
          el('div', { class: 'dep-note' }, engine.available ? engine.location : engine.purpose),
          engine.available ? null : el('div', { class: 'dep-install' }, engine.install)
        )
      ));
    }
  }

  const appCard = card({
    title: 'Appearance & defaults',
    subtitle: 'Settings are stored locally and applied immediately.',
    body: el('div', { class: 'settings-group' },
      el('div', { class: 'settings-row' },
        el('div', { class: 'settings-copy' }, el('div', { class: 'settings-title' }, 'Theme'), el('div', { class: 'settings-description' }, 'Dark is the default. Light theme is available for bright environments.')),
        themeSegmented
      ),
      el('div', { class: 'settings-row' },
        el('div', { class: 'settings-copy' }, el('div', { class: 'settings-title' }, 'Preferred output folder'), el('div', { class: 'settings-description' }, 'Used as the starting folder in save dialogs. You still choose a destination per operation.')),
        el('div', { class: 'settings-control', style: { minWidth: '280px' } }, outputPicker.element)
      ),
      keepMetadata,
      el('div', { class: 'settings-row' },
        el('div', { class: 'settings-copy' }, el('div', { class: 'settings-title' }, 'History'), el('div', { class: 'settings-description' }, 'Favorites and recently used tools stay on this device.')),
        el('div', { class: 'btn-group' }, clearRecents, clearFavorites)
      )
    )
  });

  const depsCard = card({
    title: 'Conversion engines',
    subtitle: 'Optional external engines found on PATH. The app works without them.',
    actions: [refreshDeps],
    body: el('div', { class: 'stack' }, depsSummary, depsHost, alertBox({
      title: 'Installation scripts',
      message: 'Windows: install.bat · Linux/macOS: ./install.sh · Verification: npm run check-deps',
      variant: 'info'
    }))
  });

  const privacyCard = card({
    title: 'Privacy',
    body: el('div', { class: 'stack' },
      alertBox({ title: 'Local by default', message: 'NEXUS Tools does not use accounts, telemetry or cloud conversion. Files stay on this computer.', variant: 'success' }),
      alertBox({ title: 'Explicit access', message: 'The app only touches files and folders selected through native dialogs or drag and drop.', variant: 'info' })
    )
  });

  container.append(
    el('div', { class: 'settings-layout' },
      el('div', { class: 'stack' }, appCard, privacyCard),
      el('div', { class: 'stack' }, depsCard)
    )
  );

  renderTheme();
  loadDeps();
}
