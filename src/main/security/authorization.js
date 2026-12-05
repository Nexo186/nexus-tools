'use strict';

const path = require('node:path');
const { NexusError } = require('../utils/errors');
const { assertAbsolutePath, pathExists } = require('../utils/paths');

/**
 * The renderer can only ask the main process to touch paths the user has
 * explicitly chosen in a native dialog or dropped onto the window.
 */
class PathAuthorizer {
  constructor() {
    this.files = new Set();
    this.directories = new Set();
  }

  static key(value) {
    const resolved = path.resolve(value);
    return process.platform === 'linux' ? resolved : resolved.toLowerCase();
  }

  authorizeFile(filePath) {
    const normalized = assertAbsolutePath(filePath, 'file path');
    this.files.add(PathAuthorizer.key(normalized));
    return normalized;
  }

  authorizeDirectory(dirPath) {
    const normalized = assertAbsolutePath(dirPath, 'directory');
    this.directories.add(PathAuthorizer.key(normalized));
    return normalized;
  }

  isFileAuthorized(filePath) {
    const key = PathAuthorizer.key(filePath);
    if (this.files.has(key)) return true;
    const parent = PathAuthorizer.key(path.dirname(filePath));
    return this.directories.has(parent);
  }

  isDirectoryAuthorized(dirPath) {
    return this.directories.has(PathAuthorizer.key(dirPath));
  }

  assertFile(filePath) {
    const normalized = assertAbsolutePath(filePath, 'file path');
    if (!this.isFileAuthorized(normalized)) {
      throw new NexusError(
        'PATH_NOT_AUTHORIZED',
        'That file was not selected by the user. Choose it with the file picker or drag and drop it.'
      );
    }
    return normalized;
  }

  assertDirectory(dirPath) {
    const normalized = assertAbsolutePath(dirPath, 'directory');
    if (!this.isDirectoryAuthorized(normalized)) {
      throw new NexusError(
        'PATH_NOT_AUTHORIZED',
        'That folder was not selected by the user. Choose it with the folder picker.'
      );
    }
    return normalized;
  }

  async authorizeDroppedFile(filePath) {
    const normalized = assertAbsolutePath(filePath, 'dropped file');
    if (!(await pathExists(normalized))) {
      throw new NexusError('FILE_NOT_FOUND', `The dropped file could not be found: ${path.basename(normalized)}`);
    }
    this.authorizeFile(normalized);
    return normalized;
  }
}

module.exports = { PathAuthorizer };
