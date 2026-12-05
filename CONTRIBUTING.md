# Contributing to NEXUS Tools

Thanks for helping improve NEXUS. This project values working, tested
functionality over impressive-looking demos.

## Setup

1. Install Node.js 22 or newer.
2. Install dependencies:
   - Windows: `install.bat`
   - Linux/macOS: `./install.sh`
   - or manually: `npm ci`
3. Verify: `npm run check-deps`
4. Run the app: `npm start`

## Before opening a pull request

Run all of these and make sure they pass:

```sh
npm run lint
npm test
npm run test:smoke
```

`npm test` regenerates synthetic fixtures and runs every suite. Never point
tests at personal directories or documents.

## Architecture

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) first. In short:

- `src/main/` is the Electron main process: dialogs, filesystem access,
  conversion engines and IPC handlers.
- `src/main/preload.js` is the only renderer bridge.
- `src/renderer/` is the UI; each tool is a module in `js/tools/`.
- `src/shared/` holds framework-free logic used by both UI and tests.

Keep tool logic out of the application shell and keep filesystem access in
the main process.

## Adding a tool

1. Add a main-process service under `src/main/services/` if the tool needs
   filesystem or IPC access.
2. Register an IPC handler in `src/main/ipc/ipc-handlers.js` with a Zod schema.
   Authorize every path through the `PathAuthorizer`.
3. Expose the minimal API in `src/main/preload.js`.
4. Create `src/renderer/js/tools/<tool>.js` with `meta` and `render`.
5. Register it in `src/renderer/js/registry.js`.
6. Add tests using synthetic fixtures.
7. Update `README.md` and `CHANGELOG.md`.

## Code style

- Plain JavaScript, 2-space indentation, single quotes, semicolons.
- Main process code is CommonJS; renderer and shared code use ES modules.
- No UI framework. Build DOM with the helpers in `js/components/dom.js`.
- Prefer small, focused functions and explicit error messages.
- Never trust a file extension; validate content.
- Never overwrite or delete user data without an explicit user decision.

## Commit messages

Use short imperative subjects, optionally with a conventional prefix:

```
feat: add CSV explorer
fix: keep original PDF when merging
docs: clarify Linux install steps
test: cover batch overwrite collisions
```

## Security

Please read [SECURITY.md](SECURITY.md) before changing IPC, preload,
filesystem or path-handling code. Do not open a public issue for a
vulnerability; use the private reporting channel described there.

## AI-assisted contributions

This project itself was built with heavy AI assistance. AI-assisted pull
requests are welcome, but you are responsible for what you submit:

- say so in the pull request description (which tool, and what you verified);
- make sure tests cover the behaviour, not just the happy path;
- do not submit unreviewed generated code for security-sensitive areas
  (IPC, preload, path handling) without explaining your review.

## Licensing

By contributing you agree that your contributions are licensed under the
project's MIT license.
