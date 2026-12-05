'use strict';

const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');

/**
 * Create a private temporary directory for intermediate processing.
 * Callers must always use withTempDir so cleanup happens even on failure.
 */
async function createTempDir(prefix = 'nexus-') {
  return fsp.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function withTempDir(fn, prefix = 'nexus-') {
  const dir = await createTempDir(prefix);
  try {
    return await fn(dir);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

module.exports = { createTempDir, withTempDir };
