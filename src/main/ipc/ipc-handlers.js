'use strict';

const path = require('node:path');
const fsp = require('node:fs').promises;
const { ipcMain, dialog, shell, app } = require('electron');
const { z } = require('zod');
const { NexusError, toUserError } = require('../utils/errors');
const { assertAbsolutePath, writeFileAtomic } = require('../utils/paths');
const { detectExternalEngines } = require('../dependencies/dependency-check');
const { DOCUMENT_FORMATS } = require('../services/conversion/formats');
const { getMatrix } = require('../services/conversion/registry');
const { convertBatch } = require('../services/conversion');
const { inspectPdf, runPdfOperation } = require('../services/pdf-service');
const { runImageBatch } = require('../services/image-service');
const { scanFolder, buildPlan, applyRename, undoStatus, undoLastRename } = require('../services/rename-service');

const FILTERS = {
  documents: [{ name: 'Documents', extensions: ['txt', 'md', 'html', 'htm', 'docx', 'pdf', 'rtf', 'odt', 'csv', 'json'] }],
  images: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'tif', 'tiff', 'gif', 'avif'] }],
  pdf: [{ name: 'PDF documents', extensions: ['pdf'] }],
  text: [{ name: 'Text', extensions: ['txt', 'md', 'json', 'csv', 'log', 'xml', 'html'] }],
  json: [{ name: 'JSON', extensions: ['json'] }],
  all: [{ name: 'All files', extensions: ['*'] }]
};

const pathSchema = z.string().min(1).max(4096);
const jobIdSchema = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
const kindSchema = z.enum(['documents', 'images', 'pdf', 'text', 'json', 'all']).default('all');

function createJobRegistry() {
  const jobs = new Map();
  return {
    start(jobId) {
      if (jobs.has(jobId)) throw new NexusError('JOB_EXISTS', 'That job is already running.');
      const controller = new AbortController();
      jobs.set(jobId, controller);
      return controller;
    },
    cancel(jobId) {
      const controller = jobs.get(jobId);
      if (controller) controller.abort();
      return { cancelled: Boolean(controller) };
    },
    finish(jobId) {
      jobs.delete(jobId);
    }
  };
}

function registerIpcHandlers({ settings, authorizer, getWindow, undoDir }) {
  const jobs = createJobRegistry();

  /**
   * Trust only the main frame of the application's own window, and only when
   * it is showing a local file URL.
   *
   * Do not compare the URL against a prefix built from __dirname: the portable
   * build runs from a temp path that may use Windows short names (MUHAMM~1),
   * so identical locations can have different string forms. WebContents
   * identity is exact and does not depend on path spelling.
   */
  function assertTrustedSender(event) {
    const window = getWindow();
    const frame = event.senderFrame;
    const trusted =
      Boolean(window) &&
      !window.isDestroyed() &&
      event.sender === window.webContents &&
      Boolean(frame) &&
      frame === event.sender.mainFrame;
    let protocol = null;
    if (trusted) {
      try {
        protocol = new URL(frame.url).protocol;
      } catch {
        protocol = null;
      }
    }
    if (!trusted || protocol !== 'file:') {
      throw new NexusError('UNTRUSTED_SENDER', 'This request did not come from the NEXUS Tools window.');
    }
  }

  function handle(channel, schema, fn) {
    ipcMain.handle(channel, async (event, payload) => {
      try {
        assertTrustedSender(event);
        const parsed = schema.safeParse(payload ?? {});
        if (!parsed.success) {
          const issue = parsed.error.issues[0];
          throw new NexusError('INVALID_REQUEST', `Invalid request: ${issue ? issue.message : 'bad payload'}`);
        }
        return { ok: true, data: await fn(parsed.data, event) };
      } catch (error) {
        return { ok: false, error: toUserError(error) };
      }
    });
  }

  function sendProgress(event, payload) {
    try {
      if (!event.sender.isDestroyed()) event.sender.send('job:progress', payload);
    } catch {
      // The window may have closed while a job was running.
    }
  }

  function parentWindow() {
    const window = getWindow();
    return window && !window.isDestroyed() ? window : undefined;
  }

  function filtersFor(kind) {
    return FILTERS[kind] || FILTERS.all;
  }

  handle('app:info', z.object({}), async () => ({
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node
  }));

  handle('deps:check', z.object({}), async () => ({
    engines: detectExternalEngines(),
    platform: process.platform,
    node: process.versions.node
  }));

  handle('settings:get', z.object({}), async () => settings.get());
  handle('settings:update', z.record(z.string(), z.unknown()), async (patch) => settings.update(patch));
  handle('settings:toggleFavorite', z.object({ toolId: z.string().regex(/^[a-z0-9-]{1,60}$/) }), async ({ toolId }) =>
    settings.toggleFavorite(toolId)
  );
  handle('settings:addRecent', z.object({ toolId: z.string().regex(/^[a-z0-9-]{1,60}$/) }), async ({ toolId }) =>
    settings.addRecentTool(toolId)
  );

  handle('dialog:openFiles', z.object({ kind: kindSchema, title: z.string().max(120).optional() }), async ({ kind, title }) => {
    const result = await dialog.showOpenDialog(parentWindow(), {
      title: title || 'Select files',
      properties: ['openFile', 'multiSelections'],
      filters: filtersFor(kind)
    });
    if (result.canceled) return { canceled: true, files: [] };
    for (const file of result.filePaths) authorizer.authorizeFile(file);
    return { canceled: false, files: result.filePaths };
  });

  handle('dialog:openFile', z.object({ kind: kindSchema, title: z.string().max(120).optional() }), async ({ kind, title }) => {
    const result = await dialog.showOpenDialog(parentWindow(), {
      title: title || 'Select a file',
      properties: ['openFile'],
      filters: filtersFor(kind)
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true, file: null };
    authorizer.authorizeFile(result.filePaths[0]);
    return { canceled: false, file: result.filePaths[0] };
  });

  handle('dialog:openDirectory', z.object({ title: z.string().max(120).optional(), defaultPath: pathSchema.optional() }), async ({ title, defaultPath }) => {
    const result = await dialog.showOpenDialog(parentWindow(), {
      title: title || 'Select a folder',
      defaultPath: defaultPath || undefined,
      properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true, directory: null };
    authorizer.authorizeDirectory(result.filePaths[0]);
    return { canceled: false, directory: result.filePaths[0] };
  });

  handle('dialog:saveFile', z.object({
    defaultName: z.string().min(1).max(180).optional(),
    content: z.string().max(50 * 1024 * 1024),
    kind: kindSchema.optional(),
    title: z.string().max(120).optional()
  }), async ({ defaultName, content, kind, title }) => {
    const current = await settings.get();
    const safeName = path.basename(defaultName || 'untitled.txt');
    const defaultDir = current.lastOutputDir || app.getPath('documents');
    const result = await dialog.showSaveDialog(parentWindow(), {
      title: title || 'Save file',
      defaultPath: path.join(defaultDir, safeName),
      filters: filtersFor(kind || 'all')
    });
    if (result.canceled || !result.filePath) return { canceled: true, file: null };
    const target = assertAbsolutePath(result.filePath, 'save path');
    await writeFileAtomic(target, content);
    authorizer.authorizeFile(target);
    authorizer.authorizeDirectory(path.dirname(target));
    return { canceled: false, file: target };
  });

  handle('files:authorizeDropped', z.object({ paths: z.array(pathSchema).min(1).max(200) }), async ({ paths }) => {
    const authorized = [];
    for (const filePath of paths) {
      const normalized = await authorizer.authorizeDroppedFile(filePath);
      const stat = await fsp.stat(normalized);
      if (!stat.isFile()) throw new NexusError('NOT_A_FILE', `Dropped items must be files: ${path.basename(normalized)}`);
      authorized.push(normalized);
    }
    return { paths: authorized };
  });

  handle('files:readText', z.object({ path: pathSchema }), async ({ path: filePath }) => {
    const target = authorizer.assertFile(filePath);
    const stat = await fsp.stat(target);
    if (!stat.isFile()) throw new NexusError('NOT_A_FILE', 'That path is not a file.');
    if (stat.size > 50 * 1024 * 1024) throw new NexusError('FILE_TOO_LARGE', 'That file is too large to open in the text editor (limit 50 MB).');
    const text = await fsp.readFile(target, 'utf8');
    return { path: target, fileName: path.basename(target), size: stat.size, text };
  });

  function assertShellTarget(target) {
    const normalized = assertAbsolutePath(target, 'path');
    if (
      authorizer.isDirectoryAuthorized(normalized) ||
      authorizer.isFileAuthorized(normalized) ||
      authorizer.isDirectoryAuthorized(path.dirname(normalized))
    ) {
      return normalized;
    }
    throw new NexusError('PATH_NOT_AUTHORIZED', 'That location was not selected by the user.');
  }

  handle('shell:openPath', z.object({ path: pathSchema }), async ({ path: target }) => {
    const normalized = assertShellTarget(target);
    const error = await shell.openPath(normalized);
    if (error) throw new NexusError('OPEN_FAILED', error);
    return { opened: normalized };
  });

  handle('shell:showItemInFolder', z.object({ path: pathSchema }), async ({ path: target }) => {
    const normalized = assertShellTarget(target);
    shell.showItemInFolder(normalized);
    return { shown: normalized };
  });

  handle('conversion:matrix', z.object({}), async () => {
    const engines = detectExternalEngines();
    return { matrix: getMatrix(engines), formats: DOCUMENT_FORMATS, engines };
  });

  handle('conversion:run', z.object({
    jobId: jobIdSchema,
    files: z.array(pathSchema).min(1).max(200),
    outputDir: pathSchema,
    targetFormat: z.string().min(1).max(12),
    overwrite: z.boolean().default(false),
    preferExternal: z.boolean().default(false)
  }), async (payload, event) => {
    const outputDir = authorizer.assertDirectory(payload.outputDir);
    const files = payload.files.map((file) => authorizer.assertFile(file));
    const controller = jobs.start(payload.jobId);
    const abortOnClose = () => controller.abort();
    event.sender.once('destroyed', abortOnClose);
    try {
      return await convertBatch(
        { files, outputDir, targetFormat: payload.targetFormat, overwrite: payload.overwrite, preferExternal: payload.preferExternal },
        {
          signal: controller.signal,
          onProgress: (progress) => sendProgress(event, { jobId: payload.jobId, kind: 'conversion', ...progress })
        }
      );
    } finally {
      jobs.finish(payload.jobId);
      if (!event.sender.isDestroyed()) event.sender.removeListener('destroyed', abortOnClose);
    }
  });

  handle('conversion:cancel', z.object({ jobId: jobIdSchema }), async ({ jobId }) => jobs.cancel(jobId));

  handle('pdf:inspect', z.object({ path: pathSchema }), async ({ path: filePath }) => inspectPdf(authorizer.assertFile(filePath)));

  handle('pdf:run', z.object({
    inputs: z.array(pathSchema).min(1).max(100),
    outputDir: pathSchema,
    operation: z.enum(['merge', 'split', 'extract', 'rotate', 'reorder', 'delete', 'compress', 'watermark', 'extract-text']),
    options: z.object({
      pages: z.string().max(10000).optional(),
      ranges: z.string().max(10000).optional(),
      angle: z.number().optional(),
      order: z.string().max(10000).optional(),
      text: z.string().max(200).optional(),
      opacity: z.number().optional(),
      fontSize: z.number().optional(),
      color: z.string().max(20).optional(),
      outputName: z.string().max(180).optional(),
      removeMetadata: z.boolean().optional()
    }).default({}),
    overwrite: z.boolean().default(false)
  }), async (payload) => {
    const outputDir = authorizer.assertDirectory(payload.outputDir);
    const inputs = payload.inputs.map((file) => authorizer.assertFile(file));
    return runPdfOperation({ inputs, outputDir, operation: payload.operation, options: payload.options, overwrite: payload.overwrite });
  });

  handle('image:run', z.object({
    jobId: jobIdSchema,
    files: z.array(pathSchema).min(1).max(200),
    outputDir: pathSchema,
    operation: z.enum(['convert', 'resize', 'compress', 'rotate', 'crop']),
    options: z.object({
      outputFormat: z.enum(['png', 'jpeg', 'jpg', 'webp', 'bmp']).optional(),
      quality: z.number().min(1).max(100).optional(),
      width: z.number().int().min(1).max(30000).optional(),
      height: z.number().int().min(1).max(30000).optional(),
      fit: z.enum(['inside', 'cover', 'fill', 'contain', 'outside']).optional(),
      withoutEnlargement: z.boolean().optional(),
      left: z.number().int().min(0).optional(),
      top: z.number().int().min(0).optional(),
      angle: z.number().min(-3600).max(3600).optional(),
      background: z.string().max(30).optional()
    }).default({}),
    overwrite: z.boolean().default(false),
    keepMetadata: z.boolean().default(false)
  }), async (payload, event) => {
    const outputDir = authorizer.assertDirectory(payload.outputDir);
    const files = payload.files.map((file) => authorizer.assertFile(file));
    const controller = jobs.start(payload.jobId);
    const abortOnClose = () => controller.abort();
    event.sender.once('destroyed', abortOnClose);
    try {
      return await runImageBatch(
        {
          files,
          outputDir,
          operation: payload.operation,
          options: payload.options,
          overwrite: payload.overwrite,
          keepMetadata: payload.keepMetadata
        },
        {
          signal: controller.signal,
          onProgress: (progress) => sendProgress(event, { jobId: payload.jobId, kind: 'image', ...progress })
        }
      );
    } finally {
      jobs.finish(payload.jobId);
      if (!event.sender.isDestroyed()) event.sender.removeListener('destroyed', abortOnClose);
    }
  });

  handle('image:cancel', z.object({ jobId: jobIdSchema }), async ({ jobId }) => jobs.cancel(jobId));

  handle('rename:scan', z.object({ folder: pathSchema }), async ({ folder }) => scanFolder(authorizer.assertDirectory(folder)));

  const renameRulesSchema = z.object({
    find: z.string().max(500).optional(),
    replace: z.string().max(500).optional(),
    useRegex: z.boolean().optional(),
    caseSensitive: z.boolean().optional(),
    prefix: z.string().max(200).optional(),
    suffix: z.string().max(200).optional(),
    caseMode: z.enum(['none', 'lower', 'upper', 'title']).optional(),
    numbering: z.object({
      enabled: z.boolean(),
      start: z.number().int().min(0).max(1_000_000).optional(),
      padding: z.number().int().min(1).max(12).optional(),
      position: z.enum(['prefix', 'suffix']).optional()
    }).optional(),
    date: z.object({
      enabled: z.boolean(),
      format: z.string().max(80).optional(),
      position: z.enum(['prefix', 'suffix']).optional()
    }).optional(),
    extension: z.object({
      enabled: z.boolean(),
      value: z.string().max(20).optional()
    }).optional()
  });

  const renameSelectionSchema = z.object({
    folder: pathSchema,
    fileNames: z.array(z.string().min(1).max(255)).max(5000).optional(),
    rules: renameRulesSchema
  });

  handle('rename:preview', renameSelectionSchema, async ({ folder, fileNames, rules }) =>
    buildPlan(authorizer.assertDirectory(folder), fileNames, rules)
  );

  handle('rename:apply', renameSelectionSchema.extend({ confirmed: z.boolean() }), async ({ folder, fileNames, rules, confirmed }) =>
    applyRename({ folder: authorizer.assertDirectory(folder), fileNames, rules, confirmed, undoDir })
  );

  handle('rename:undoStatus', z.object({}), async () => undoStatus(undoDir));

  handle('rename:undo', z.object({ folder: pathSchema.optional() }), async ({ folder }) => {
    const status = await undoStatus(undoDir);
    if (!status.manifest) throw new NexusError('NOTHING_TO_UNDO', 'There is no rename operation to undo.');
    const targetFolder = folder || status.manifest.folder;
    authorizer.assertDirectory(targetFolder);
    const normalize = (value) => {
      const resolved = path.resolve(value);
      return process.platform === 'linux' ? resolved : resolved.toLowerCase();
    };
    if (normalize(targetFolder) !== normalize(status.manifest.folder)) {
      throw new NexusError('UNDO_FOLDER_MISMATCH', 'Select the folder that contains the renamed files.');
    }
    return undoLastRename(undoDir);
  });
}

module.exports = { registerIpcHandlers, FILTERS };
