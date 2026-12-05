# Installation guide

## Prerequisites

- Node.js **22 or newer** (includes npm)
- Windows 10/11, Linux, or macOS
- About 1 GB of free disk space for dependencies and Electron

No internet connection is needed after installation. Optional external conversion engines can be installed separately, but the built-in tools do not require them.

## Windows

1. Install Node.js from <https://nodejs.org/>.
2. Open Command Prompt or PowerShell in the project folder.
3. Run:

   ```bat
   install.bat
   ```

4. Start:

   ```bat
   npm start
   ```

`install.bat` checks Node/npm, installs the pinned dependency tree, and runs the dependency verifier.

## Linux and macOS

1. Install Node.js 22+.
2. In a terminal:

   ```sh
   chmod +x install.sh
   ./install.sh
   npm start
   ```

On Linux, Electron may need a display server and common desktop libraries. On minimal/headless systems use `xvfb-run -a npm run test:smoke` for the smoke test.

macOS may ask for permission the first time a folder or file is accessed. Grant access only to the location you choose in the app.

## Manual installation

```sh
npm ci
npm run check-deps
npm start
```

If `package-lock.json` is not available, use `npm install` instead of `npm ci`.

## Optional conversion engines

These are **not required** and are never downloaded automatically by the app.

| Engine | Adds | Windows | Linux | macOS |
| --- | --- | --- | --- | --- |
| Pandoc | Structure-preserving document conversions | `winget install --id JohnMacFarlane.Pandoc` | `sudo apt install pandoc` | `brew install pandoc` |
| LibreOffice | High-fidelity office/PDF conversion | `winget install --id TheDocumentFoundation.LibreOffice` | `sudo apt install libreoffice` | `brew install --cask libreoffice` |
| pdftotext | Faster PDF text extraction | `winget install --id Xpdf.XpdfReader` | `sudo apt install poppler-utils` | `brew install poppler` |

After installing an engine, restart NEXUS Tools and use **Settings → Conversion engines → Refresh**, or run `npm run check-deps`.

## Packaging

```sh
npm run dist:win
npm run dist:linux
npm run dist:mac
```

Packaging for a platform is best done on that platform. Outputs are written to `release/`.

## Verifying the installation

```sh
npm run check-deps
npm test
npm run test:smoke
```

`check-deps` reports required JavaScript packages, the native `sharp` runtime and optional engines. `npm test` uses only synthetic fixtures.
