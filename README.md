# NEXUS Tools

A local-first desktop toolbox for documents, PDFs, images, filenames, JSON and text.

NEXUS Tools is built with Electron and plain web technologies. It never uploads files, never requires an account, and does not scan personal folders. Every operation works on files you explicitly choose.

## What is implemented

| Tool | Working features |
| --- | --- |
| **Universal File Converter** | TXT, Markdown, HTML, DOCX, PDF, RTF, ODT, CSV and JSON input/output through an explicit capability registry. Batch conversion, progress, per-file errors, drag and drop, collision-safe outputs, optional overwrite confirmation. |
| **PDF Workshop** | Merge, split, extract pages, rotate, reorder, delete pages, best-effort compression, text watermark, and text extraction. Read-only preview for reasonably sized PDFs. |
| **Image Toolkit** | PNG/JPEG/WebP/BMP conversion, resize, compress, rotate, crop, batch processing, quality controls, input/output size comparison. BMP works through a built-in cross-platform codec. |
| **Bulk File Renamer** | Find/replace, regex, prefix/suffix, sequential numbering, date naming, extension changes, case changes, preview, duplicate/conflict detection, two-phase apply, and undo of the last rename. |
| **JSON Studio** | Format, minify, validate with line/column errors, syntax highlighting, structural comparison, copy and save. |
| **Text Toolkit** | Cleanup, whitespace removal, duplicate-line removal, sorting, case changes, live counts, find/replace, Base64 encode/decode, line numbering, open/save/copy. |
| **System Check** | Runtime information, optional conversion engine detection, install hints and diagnostics copy. |

Additional architecture support:

- Tool modules can be added without rewriting navigation or the application shell. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- Conversion logic lives in a separate engine module with a capability registry.
- All automated test fixtures are synthetic. See [test-data/README.md](test-data/README.md).

## How this was built

NEXUS Tools was built with heavy AI assistance: an agentic coding assistant
generated and iterated on most of the code, under human direction and review.
The maintainer chose the scope, tools, design and priorities, and validated the
result.

That is exactly why the project invests in what a human reviewer would otherwise
provide: synthetic test fixtures, 100+ automated tests, cross-platform CI, an
Electron smoke test, dependency verification and reproducible releases.

Treat it as you would any young codebase: read the code before trusting it with
a sensitive workflow, and report anything that looks wrong. AI-assisted
contributions are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).

## Privacy and file safety

- No cloud processing, accounts, telemetry or online conversion.
- No automatic scanning of the home directory, Documents, Desktop, Downloads, Pictures or other personal folders.
- Files can only be read after a native file dialog selection or an explicit drag and drop.
- Output folders must be selected by the user.
- Source files are never deleted or modified.
- Existing outputs are renamed automatically unless the user explicitly confirms overwrite.
- Intermediate files are written to a private temporary directory and cleaned up.
- Electron runs with context isolation, no renderer Node integration, a narrow preload bridge, validated IPC payloads and a restrictive Content Security Policy.

## Requirements

- **Node.js 22 or newer** and npm (for development and running from source).
- Windows 10/11, a modern Linux distribution, or macOS.
- No internet connection is needed after installation.

Optional external engines add higher-fidelity conversion paths:

- [Pandoc](https://pandoc.org/)
- LibreOffice
- `pdftotext` (from Poppler/Xpdf) for faster PDF text extraction

The built-in converter works without them. Install commands are printed by the dependency checker and shown in Settings → Conversion engines.

## Install and run

### Windows

```bat
install.bat
npm start
```

### Linux / macOS

```sh
chmod +x install.sh
./install.sh
npm start
```

The install scripts verify Node/npm, install pinned dependencies and run the dependency check.

### Manual install

```sh
npm ci
npm run check-deps
npm start
```

## Dependency management

- `install.bat` / `install.sh` install dependencies and verify them.
- `npm run check-deps` (or `node scripts/check-dependencies.js`) reports required modules, the native `sharp` runtime, and optional external engines.
- Missing dependencies produce an actionable error instead of a silent failure.
- Versions are pinned in `package.json`; `package-lock.json` locks the full tree.
- No dependency is downloaded or executed at application runtime.

See [docs/INSTALL.md](docs/INSTALL.md) for platform details and [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) for common issues.

## Commands

```sh
npm start           # launch the desktop app
npm run dev         # launch with developer tools
npm run lint        # dependency-free syntax/structure checks
npm test            # generate synthetic fixtures and run all tests
npm run test:smoke  # launch Electron headlessly, render every page and exercise key UI/IPC flows
npm run verify      # check dependencies + lint + tests + smoke test
npm run fixtures    # regenerate test-data/generated
npm run check-deps  # dependency verification
npm run dist:win    # package for Windows (NSIS + portable)
npm run dist:linux  # package for Linux (AppImage + deb)
npm run dist:mac    # package for macOS (dmg)
```

Packaging commands must be run on (or cross-configured for) the target platform. Output goes to `release/`.

The latest release is [v1.0.2](https://github.com/muhammodnader-design/nexus-tools/releases/tag/v1.0.2):

- `NEXUS.Tools.Setup.1.0.2.exe` – Windows installer
- `NEXUS.Tools.1.0.2.exe` – portable Windows app
- `NEXUS.Tools-1.0.2.AppImage` / `nexus-tools_1.0.2_amd64.deb` – Linux
- `NEXUS.Tools-1.0.2-arm64.dmg` – macOS (Apple Silicon)
- `SHA256SUMS.txt` – checksums for the published assets

See [docs/RELEASING.md](docs/RELEASING.md) for the release checklist and [CHANGELOG.md](CHANGELOG.md) for what changed in each version.

## Supported conversions

The UI shows the live capability list for the selected output format. Conversion paths are explicit and labelled:

- **High fidelity** – available through an installed external engine.
- **Basic** – built-in structure-preserving conversion.
- **Layout simplified** – built-in PDF writer flattens complex page layout.
- **Text only** – PDF or office input is reduced to readable text before writing.

Examples:

- TXT/Markdown/HTML/RTF/DOCX/ODT/PDF → TXT, Markdown, HTML, DOCX, PDF, RTF or ODT.
- PDF → text-based formats (text extraction first; images/tables may be lost).
- CSV ↔ JSON, and CSV/JSON → TXT, Markdown, HTML, DOCX, PDF, RTF or ODT.
- Not every pair is supported. Unsupported paths are rejected with a message listing valid targets.

## Testing

`npm test` creates fresh synthetic fixtures (documents, PDFs, images, corrupted files) and verifies:

- every declared built-in conversion path produces a non-empty, validated output;
- content markers survive appropriate conversions;
- source files remain byte-for-byte unchanged;
- existing files are not overwritten unexpectedly;
- all PDF operations, image operations, rename/undo flows and shared JSON/text utilities;
- corrupted, empty, mismatched and unsupported inputs fail gracefully.

`npm run test:smoke` launches Electron, renders every page, opens search, toggles theme, formats JSON, transforms text, and exercises PDF inspection through the preload IPC bridge.

The GitHub Actions test matrix (`.github/workflows/test.yml`) runs the full suite plus the Electron smoke test on Windows, Linux and macOS; all three are green on `main`. The Windows installers were built and verified locally. Linux and macOS installers are produced from the same tag by the Release workflow.

## Known limitations

- Encrypted/password-protected PDFs cannot be modified. The app reports this clearly.
- Scanned PDFs without a text layer cannot be text-extracted; OCR is not part of this release.
- Built-in conversion simplifies complex layout, styling, tables and embedded objects. Install Pandoc or LibreOffice for higher fidelity where the capability list offers it.
- PDF writing uses Noto Sans, which covers Latin/Greek/Cyrillic but not CJK glyphs. Text extraction of such PDFs may be incomplete.
- Very large files are capped (512 MB for document/image input, 1 GB for PDF operations) to fail safely instead of exhausting memory.
- Rename undo keeps only the most recent operation.
- External engines are optional and not bundled.

## Project structure

```text
src/main/        Electron main process, IPC, services, security, settings
src/main/preload.js
src/renderer/    UI, pages, tool modules, shared components, styles
src/shared/      Framework-free JSON/text utilities used by UI and tests
src/assets/      App icon and Noto Sans fonts (SIL OFL)
scripts/         Dependency check, lint, fixture generator, smoke test
tests/           Automated tests
test-data/       Synthetic fixture documentation/generated data
docs/            Architecture, installation, troubleshooting and releasing
.github/         CI (test matrix) and release workflows
```

## Contributing and releases

- [CONTRIBUTING.md](CONTRIBUTING.md) – setup, code style, adding a tool.
- [SECURITY.md](SECURITY.md) – security model and private vulnerability reporting.
- [CHANGELOG.md](CHANGELOG.md) – release history.
- [docs/RELEASING.md](docs/RELEASING.md) – versioning and release checklist.
- [docs/ROADMAP.md](docs/ROADMAP.md) – priorities and the planned automation engine.

## License

MIT. Third-party dependencies and the bundled Noto Sans font retain their own licenses. See `src/assets/fonts/OFL.txt`.
