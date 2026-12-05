# Architecture

## Process model

NEXUS Tools uses three layers:

1. **Main process** (`src/main/`) – owns Electron windows, native dialogs, filesystem access, conversion engines, settings and long-running operations.
2. **Preload bridge** (`src/main/preload.js`) – exposes a small, explicit API on `window.nexus` with `contextBridge`. It never exposes `ipcRenderer`, `require`, or filesystem APIs directly.
3. **Renderer** (`src/renderer/`) – a dependency-free web UI. It has no Node integration and can only ask the main process to perform validated actions.

```
Renderer (DOM, tool modules)
        │  window.nexus.*
        ▼
Preload bridge (contextBridge)
        │  ipcRenderer.invoke
        ▼
Main process (IPC schemas → services → filesystem)
```

## Security boundaries

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webviewTag: false`.
- IPC handlers validate that the sender is the main frame of the app's renderer URL.
- Every IPC payload is parsed with a Zod schema.
- The `PathAuthorizer` tracks files and folders selected through native dialogs or drag and drop. Services only receive authorized paths.
- Renderer navigation and new windows are denied. Permissions are denied.
- A restrictive Content Security Policy allows only local scripts/styles and local/blob previews.
- File contents are never executed. HTML is stripped of active content before conversion, and generated documents are not opened automatically.
- No network access is required by the app.

## Directory map

```
src/
  main/
    main.js                 Electron lifecycle, window hardening, smoke mode
    preload.js              window.nexus bridge
    ipc/ipc-handlers.js     IPC schemas and service calls
    security/authorization.js
    settings/settings-store.js
    dependencies/dependency-check.js
    services/
      conversion/           formats, detection, readers, writers, registry, external engines, validation
      pdf-service.js
      image-service.js
      images/bmp.js
      rename-service.js
    utils/                  errors, safe paths, temporary directories
  renderer/
    index.html
    styles/
    js/
      app.js                boot, navigation, routing, search, theme
      router.js
      state.js              settings/dependency state and event bus
      registry.js          tool and category registry
      bridge.js             IPC response unwrapping
      components/           shared UI primitives
      pages/                home, category, settings, about
      tools/                one module per tool
  shared/
    json-utils.mjs          format/minify/validate/highlight/diff
    text-utils.mjs          text transforms, counts, Base64
  assets/                   icon, Noto Sans fonts (SIL OFL)
scripts/                    dependency check, fixtures, smoke test
tests/                      node:test suites
test-data/                  synthetic fixture documentation/generation
docs/
```

## Tool module contract

Each file in `src/renderer/js/tools/` exports:

```js
export const meta = {
  id: 'converter',                 // stable lowercase id
  title: 'Universal File Converter',
  description: '...',
  category: 'File Tools',
  categoryId: 'file-tools',
  icon: 'convert'                  // key in components/icons.js
};

export async function render(container, context) {
  // Build DOM inside container.
  // Return an optional cleanup function (cancel jobs, remove listeners).
  return () => {};
}
```

`src/renderer/js/registry.js` imports the modules and lists them. `app.js` renders a shared header (title, description, favorite button), then calls `render`. No tool needs to know about the router, sidebar or other tools.

To add a tool:

1. Create `src/renderer/js/tools/my-tool.js` with `meta` and `render`.
2. Import it in `registry.js` and add it to the `modules` array.
3. Add a main-process service if it needs filesystem/IPC access.
4. Add an IPC handler with a Zod schema and path authorization.
5. Add tests using synthetic fixtures.
6. Update the README feature table.

## Conversion engine

The converter is independent of the UI:

- `formats.js` – format metadata, extension mapping, content-based detection (PDF magic, ZIP archive inspection for DOCX/ODT, RTF magic, UTF-8 text heuristics).
- `registry.js` – the capability matrix. Every `from → to` path has an engine, quality label and note.
- `readers.js` – normalizes supported inputs into a common document model (`text`, `html`, optional `csvRows`/`jsonValue`).
- `writers.js` – writes the model to TXT/MD/HTML/DOCX/PDF/RTF/ODT/CSV/JSON.
- `external.js` – optional Pandoc/LibreOffice invocations with timeouts, temporary profiles and output discovery.
- `validate.js` – re-opens the generated output before reporting success.
- `index.js` – detection, capability selection, collision-safe output paths, temp cleanup, batch progress and per-file errors.

The UI gets the live matrix over IPC and shows the actual paths and limitations for the selected target format.

### Adding a conversion

1. Add the format to `DOCUMENT_FORMATS` in `formats.js`.
2. Implement a reader in `readers.js` and/or writer in `writers.js`.
3. Add capabilities in `registry.js` with honest quality labels.
4. Extend `validateOutput`.
5. Add a synthetic fixture and a test.

## File safety invariants

- Input paths and output directories are authorized before use.
- `resolveOutputPath` never returns an input path and never overwrites without explicit `overwrite`.
- Outputs are written to a temporary file, validated, then moved into place.
- Inputs are fingerprinted before/after PDF operations.
- Renaming uses a two-phase staging process with rollback and an undo manifest.
- Temporary directories are removed in `finally` blocks.
- Files are size-capped and errors are surfaced as user-facing `NexusError` codes.

## Settings and state

`SettingsStore` persists a small, merged JSON object in Electron's user-data directory. Corrupted settings fall back to defaults. Renderer `state.js` caches settings, applies the theme and emits events for UI updates.

## Testing

- `npm test` generates synthetic fixtures and runs `node:test` suites:
  - conversion matrix and preservation;
  - PDF operations and page validation;
  - image operations and BMP codec;
  - rename preview/apply/undo;
  - path authorization and settings;
  - shared JSON/text utilities.
- `npm run test:smoke` launches Electron hidden, renders every route, exercises search/theme/JSON/text UI flows and checks PDF inspection through the IPC bridge.
- `.github/workflows/test.yml` runs the suite on Windows, Linux and macOS.

Fixtures are generated by `scripts/generate-fixtures.js`; no personal files are used.

## Deliberate limitations

- No OCR.
- No encrypted PDF modification.
- Built-in layout fidelity is limited; external engines are optional.
- PDF writing uses Noto Sans (Latin/Greek/Cyrillic coverage).
- Rename undo stores only the latest operation.
