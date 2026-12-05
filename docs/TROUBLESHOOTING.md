# Troubleshooting

## `electron` is missing or the app will not start

The Electron binary is downloaded by its install script. If it is missing:

```sh
node node_modules/electron/install.js
npm start
```

If a proxy blocks the download, configure npm/Electron mirror settings or install from a network that allows it. After installation, NEXUS Tools runs offline.

## `sharp` fails to load

`sharp` includes platform-specific native binaries. Reinstall for the current platform:

```sh
npm rebuild sharp
npm run check-deps
```

If the failure persists, delete `node_modules` and `package-lock.json`, then reinstall on the target platform. Do not copy `node_modules` between machines or operating systems.

## Native dialog does not open / app appears frozen

Check that the app has a display server. On Linux:

```sh
echo $DISPLAY
xvfb-run -a npm start   # for headless testing only
```

Dialogs are intentionally blocked in headless environments.

## A conversion is unavailable

The capability list in the converter is authoritative. Some paths are intentionally unsupported (for example PDF → CSV). Install Pandoc or LibreOffice to unlock extra high-fidelity paths, then refresh dependencies.

## PDF is encrypted / password protected

NEXUS Tools does not decrypt PDFs. Remove the password in a trusted PDF tool first. The app reports the file as encrypted instead of modifying it.

## PDF text extraction returns nothing

The PDF probably contains scanned images rather than selectable text. OCR is not included in this release. Install an OCR tool and create a text-layer PDF first, or install `pdftotext` and retry.

## A file is locked / permission denied

Close the file in other applications (especially Office, PDF viewers and image editors) and retry. Check that the output folder is writable. On Windows, antivirus/indexers can briefly lock new files; NEXUS retries renames but reports a clear error if the lock persists.

## Conversion output looks simplified

Built-in conversion preserves text and basic structure, not complex page layout. The converter labels paths as **Layout simplified** or **Text only**. For higher fidelity:

- install LibreOffice for office/PDF paths;
- install Pandoc for Markdown/HTML/DOCX/ODT/RTF paths;
- enable **Prefer external engines when available** in the converter.

## CJK or unusual characters are missing in generated PDFs

The bundled Noto Sans font covers Latin, Greek and Cyrillic, not CJK. Generated PDF text for CJK scripts may be incomplete. Use an external engine or a dedicated font workflow for those documents.

## Output file already exists

NEXUS never overwrites silently. It creates `name (1).ext` by default. Enable the overwrite option and confirm if you really want to replace an existing file. Source inputs are still protected.

## Rename undo is unavailable

Only the most recent rename is kept. Undo is refused if a target is missing or an original name has been recreated. Choose the folder containing the renamed files when prompted.

## Test failures

Run:

```sh
npm test
```

The tests generate their own fixtures under `test-data/generated`. If a test fails after a dependency change, run `npm run fixtures` and `npm run check-deps` first. Never point tests at personal directories.

## Resetting settings

Settings are stored in the Electron user-data directory:

- Windows: `%APPDATA%\NEXUS Tools` (or the product name directory)
- Linux: `~/.config/NEXUS Tools`
- macOS: `~/Library/Application Support/NEXUS Tools`

Delete `settings.json` while the app is closed to reset preferences. This does not touch user documents. Rename undo manifests are in `rename-undo/` under the same app data directory.
