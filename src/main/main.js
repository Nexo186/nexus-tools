'use strict';

const path = require('node:path');
const { app, BrowserWindow, Menu, session } = require('electron');
const { SettingsStore } = require('./settings/settings-store');
const { PathAuthorizer } = require('./security/authorization');
const { registerIpcHandlers } = require('./ipc/ipc-handlers');

const isDev = process.argv.includes('--dev');
const isSmoke = process.argv.includes('--smoke');
let mainWindow = null;

if (isSmoke) {
  // Keep automated UI tests away from the real user's settings and history.
  app.setPath('userData', path.join(app.getPath('temp'), 'nexus-tools-smoke'));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 980,
    minHeight: 640,
    show: false,
    title: 'NEXUS Tools',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    backgroundColor: '#0a0e14',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    if (!isSmoke) mainWindow.show();
    if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
  });

  if (isSmoke) {
    const errors = [];
    mainWindow.webContents.on('console-message', (event) => {
      const level = event.level;
      if (level === 'error' || level === 3) errors.push(event.message);
    });
    mainWindow.webContents.on('did-finish-load', async () => {
      const smokePdf = path.join(__dirname, '..', '..', 'test-data', 'generated', 'sample.pdf');
      const smokePdfAvailable = require('node:fs').existsSync(smokePdf);

      // Exercise the bundled conversion engine (including the PDF font asset)
      // even in a packaged app where test fixtures are not shipped.
      let probeDir = null;
      try {
        const fsp = require('node:fs').promises;
        const os = require('node:os');
        probeDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-smoke-'));
        const probeInput = path.join(probeDir, 'probe.txt');
        await fsp.writeFile(probeInput, 'NEXUS smoke probe with Latin text and caf\u00e9.\n');
        const { convertFile } = require('./services/conversion');
        const probePdf = await convertFile({ inputPath: probeInput, outputDir: probeDir, targetFormat: 'pdf' });
        await fsp.access(probePdf.outputPath);
        const probePdfText = await convertFile({ inputPath: probePdf.outputPath, outputDir: probeDir, targetFormat: 'txt' });
        if (!(await fsp.readFile(probePdfText.outputPath, 'utf8')).includes('NEXUS smoke probe')) {
          throw new Error('PDF round-trip did not preserve the probe text');
        }
        const probeDocx = await convertFile({ inputPath: probeInput, outputDir: probeDir, targetFormat: 'docx' });
        const probeDocxText = await convertFile({ inputPath: probeDocx.outputPath, outputDir: probeDir, targetFormat: 'txt' });
        if (!(await fsp.readFile(probeDocxText.outputPath, 'utf8')).includes('NEXUS smoke probe')) {
          throw new Error('DOCX round-trip did not preserve the probe text');
        }
        const probeOdt = await convertFile({ inputPath: probeInput, outputDir: probeDir, targetFormat: 'odt' });
        const probeOdtText = await convertFile({ inputPath: probeOdt.outputPath, outputDir: probeDir, targetFormat: 'txt' });
        if (!(await fsp.readFile(probeOdtText.outputPath, 'utf8')).includes('NEXUS smoke probe')) {
          throw new Error('ODT round-trip did not preserve the probe text');
        }
        const fontFile = path.join(__dirname, '..', 'assets', 'fonts', 'NotoSans-Regular.ttf');
        if (!require('node:fs').existsSync(fontFile)) throw new Error('Bundled PDF font is missing');
        const { processImage } = require('./services/image-service');
        const probeImage = path.join(probeDir, 'probe.png');
        await require('sharp')({ create: { width: 8, height: 8, channels: 4, background: '#22d3ee' } }).png().toFile(probeImage);
        const probeConverted = await processImage({ inputPath: probeImage, outputDir: probeDir, operation: 'convert', options: { outputFormat: 'webp', quality: 70 } });
        await fsp.access(probeConverted.outputPath);
        await fsp.rm(probeDir, { recursive: true, force: true });
        probeDir = null;
        console.log('SMOKE_CONVERSION_OK');
      } catch (error) {
        if (probeDir) await require('node:fs').promises.rm(probeDir, { recursive: true, force: true }).catch(() => {});
        console.error('SMOKE_FAIL conversion probe:', error.message);
        app.quit();
        return;
      }

      try {
        const result = await mainWindow.webContents.executeJavaScript(`
          (async () => {
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            const waitFor = async (fn, timeout = 10000) => {
              const started = Date.now();
              while (Date.now() - started < timeout) {
                const value = fn();
                if (value) return value;
                await sleep(100);
              }
              return null;
            };
            await waitFor(() => document.querySelector('.home-hero'));
            const navLinks = document.querySelectorAll('.nav-link').length;
            if (!navLinks) return { ok: false, reason: 'Navigation did not render' };
            const routes = [
              '#/tool/converter', '#/tool/pdf', '#/tool/image', '#/tool/renamer',
              '#/tool/json', '#/tool/text', '#/tool/system',
              '#/settings', '#/about', '#/category/file-tools', '#/home'
            ];
            const visited = [];
            for (const route of routes) {
              location.hash = route;
              await sleep(250);
              await waitFor(() => document.querySelector('.view-inner'));
              await sleep(route.includes('/tool/') || route === '#/settings' ? 900 : 250);
              const errorBox = document.querySelector('.view-inner .alert-danger');
              if (errorBox) return { ok: false, reason: route + ': ' + errorBox.textContent.trim().slice(0, 300) };
              if (route.includes('/tool/') && !document.querySelector('.tool-header')) {
                return { ok: false, reason: route + ': tool page did not render' };
              }
              visited.push(route);
            }

            // Search palette → PDF tool.
            document.getElementById('search-trigger').click();
            await sleep(80);
            const searchInput = document.querySelector('.search-palette input');
            if (!searchInput) return { ok: false, reason: 'Search palette did not open' };
            searchInput.value = 'PDF Workshop';
            searchInput.dispatchEvent(new Event('input', { bubbles: true }));
            await sleep(80);
            searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            await sleep(500);
            if (!location.hash.includes('/tool/pdf')) return { ok: false, reason: 'Search did not navigate to the PDF tool' };

            // Theme toggle.
            const initialTheme = document.documentElement.dataset.theme;
            document.getElementById('theme-toggle').click();
            await sleep(350);
            if (document.documentElement.dataset.theme === initialTheme) return { ok: false, reason: 'Theme toggle did not change the theme' };
            document.getElementById('theme-toggle').click();
            await sleep(350);

            // Converter capability list loads from IPC.
            location.hash = '#/tool/converter';
            await sleep(300);
            if (!(await waitFor(() => document.querySelector('.capability-row'), 5000))) {
              return { ok: false, reason: 'Converter capability list did not load' };
            }

            // JSON Studio formatting.
            location.hash = '#/tool/json';
            await sleep(400);
            const jsonEditor = document.querySelector('.editor-textarea');
            jsonEditor.value = '{"a":1}';
            jsonEditor.dispatchEvent(new Event('input', { bubbles: true }));
            await sleep(300);
            const formatButton = [...document.querySelectorAll('.btn')].find((button) => button.textContent.trim() === 'Format');
            formatButton.click();
            await sleep(100);
            if (!jsonEditor.value.includes('\\n')) return { ok: false, reason: 'JSON Format did not run' };

            // Text toolkit uppercase.
            location.hash = '#/tool/text';
            await sleep(400);
            const textEditor = document.querySelector('.text-editor textarea');
            textEditor.value = 'hello';
            textEditor.dispatchEvent(new Event('input', { bubbles: true }));
            const upperButton = [...document.querySelectorAll('.btn')].find((button) => button.textContent.trim() === 'UPPERCASE');
            upperButton.click();
            await sleep(80);
            if (textEditor.value !== 'HELLO') return { ok: false, reason: 'Text uppercase transform did not run' };

            // Drag-and-drop path bridge must be callable in the sandboxed preload.
            try {
              window.nexus.files.pathForFile(new File(['x'], 'x.txt'));
            } catch (error) {
              return { ok: false, reason: 'pathForFile bridge is unavailable: ' + error.message };
            }

            // IPC authorization + PDF inspection against a synthetic fixture.
            let pdfInspect = 'skipped';
            if (${smokePdfAvailable}) {
              const pdfPath = ${JSON.stringify(smokePdf)};
              const auth = await window.nexus.files.authorizeDropped([pdfPath]);
              if (!auth.ok) return { ok: false, reason: 'Dropped-file authorization failed: ' + (auth.error && auth.error.message) };
              const inspected = await window.nexus.pdf.inspect(pdfPath);
              if (!inspected.ok || inspected.data.pageCount !== 3) {
                return { ok: false, reason: 'PDF inspect IPC failed: ' + JSON.stringify(inspected.error || inspected.data) };
              }
              pdfInspect = 'pdf-inspect-ipc';
            }

            return { ok: true, navLinks, visited, interactions: ['search', 'theme', 'converter-capabilities', 'json-format', 'text-uppercase', 'drop-path-bridge', pdfInspect], title: document.title };
          })()
        `);
        if (!result.ok) {
          console.error('SMOKE_FAIL', result.reason);
          app.exitCode = 1;
        } else if (errors.length) {
          console.error('SMOKE_FAIL console errors:', errors.join(' | '));
          app.exitCode = 1;
        } else {
          console.log('SMOKE_OK', JSON.stringify(result));
        }
      } catch (error) {
        console.error('SMOKE_FAIL', error.message);
        app.exitCode = 1;
      } finally {
        app.quit();
      }
    });
  }

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow.webContents.getURL()) event.preventDefault();
  });
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId('com.nexustools.app');
  Menu.setApplicationMenu(null);

  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  const userData = app.getPath('userData');
  const settings = new SettingsStore(userData);
  await settings.load();
  const authorizer = new PathAuthorizer();
  const undoDir = path.join(userData, 'rename-undo');
  registerIpcHandlers({
    settings,
    authorizer,
    getWindow: () => mainWindow,
    undoDir
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch((error) => {
  console.error('NEXUS Tools failed to start:', error);
  app.quit();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
