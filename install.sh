#!/usr/bin/env sh
set -eu

cd "$(dirname "$0")"

echo
echo "NEXUS Tools - Linux/macOS setup"
echo "=============================="
echo

if ! command -v node >/dev/null 2>&1; then
  echo "[FAIL] Node.js was not found."
  echo "       Install Node.js 22 or newer from https://nodejs.org/ and run this script again."
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "[FAIL] npm was not found. Reinstall Node.js with npm included."
  exit 1
fi

echo "Node.js $(node --version)"

echo
echo "Installing application dependencies..."
if [ -f package-lock.json ]; then
  npm ci --no-audit --no-fund
else
  npm install --no-audit --no-fund
fi

echo
node scripts/check-dependencies.js

echo
echo "Setup complete. Start NEXUS Tools with: npm start"
