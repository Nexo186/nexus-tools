#!/usr/bin/env node
'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');
const electron = require('electron');

const root = path.resolve(__dirname, '..');
const result = spawnSync(electron, ['.', '--smoke', '--disable-gpu'], {
  cwd: root,
  encoding: 'utf8',
  timeout: 90000,
  windowsHide: true,
  env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' }
});

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
if (result.status !== 0) {
  console.error(`Electron smoke test exited with code ${result.status}`);
  process.exit(result.status || 1);
}
if (!String(result.stdout || '').includes('SMOKE_OK')) {
  console.error('Electron smoke test did not report success.');
  process.exit(1);
}
