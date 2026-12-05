'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

function invoke(channel, payload) {
  return ipcRenderer.invoke(channel, payload);
}

contextBridge.exposeInMainWorld('nexus', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node
  },
  app: {
    info: () => invoke('app:info'),
    dependencies: () => invoke('deps:check')
  },
  settings: {
    get: () => invoke('settings:get'),
    update: (patch) => invoke('settings:update', patch),
    toggleFavorite: (toolId) => invoke('settings:toggleFavorite', { toolId }),
    addRecent: (toolId) => invoke('settings:addRecent', { toolId })
  },
  dialogs: {
    openFiles: (options) => invoke('dialog:openFiles', options || {}),
    openFile: (options) => invoke('dialog:openFile', options || {}),
    openDirectory: (options) => invoke('dialog:openDirectory', options || {}),
    saveFile: (options) => invoke('dialog:saveFile', options || {})
  },
  files: {
    pathForFile: (file) => webUtils.getPathForFile(file),
    authorizeDropped: (paths) => invoke('files:authorizeDropped', { paths }),
    readText: (filePath) => invoke('files:readText', { path: filePath }),
    saveText: (options) => invoke('dialog:saveFile', options)
  },
  shell: {
    openPath: (targetPath) => invoke('shell:openPath', { path: targetPath }),
    showItemInFolder: (targetPath) => invoke('shell:showItemInFolder', { path: targetPath })
  },
  conversion: {
    matrix: () => invoke('conversion:matrix'),
    run: (options) => invoke('conversion:run', options),
    cancel: (jobId) => invoke('conversion:cancel', { jobId })
  },
  pdf: {
    inspect: (filePath) => invoke('pdf:inspect', { path: filePath }),
    run: (options) => invoke('pdf:run', options)
  },
  images: {
    run: (options) => invoke('image:run', options),
    cancel: (jobId) => invoke('image:cancel', { jobId })
  },
  rename: {
    scan: (folder) => invoke('rename:scan', { folder }),
    preview: (options) => invoke('rename:preview', options),
    apply: (options) => invoke('rename:apply', options),
    undoStatus: () => invoke('rename:undoStatus'),
    undo: () => invoke('rename:undo')
  },
  jobs: {
    onProgress: (callback) => {
      if (typeof callback !== 'function') return;
      ipcRenderer.on('job:progress', (_event, payload) => callback(payload));
    }
  }
});
