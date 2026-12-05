# Changelog

All notable changes to NEXUS Tools are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.2] - 2026-12-05

### Fixed

- **Portable build could not start its UI.** The IPC sender check compared the
  renderer `file://` URL against a prefix built from `__dirname`. The portable
  app runs from a temporary directory whose path uses the Windows short user
  name (for example `MUHAMM~1`), so the strings differed and every IPC request
  was rejected with "This request did not come from the NEXUS Tools window".
  The check now verifies the exact WebContents and main frame instead of a
  path string, and requires a local `file:` URL.

### Changed

- Release checksums mirror GitHub's asset names (spaces replaced by dots).

## [1.0.1] - 2026-12-05

Follow-up release so the published tag has a green CI run of its own.
No application behaviour changed; installers are built from the same source.

### Fixed

- Linux CI: install the Electron binary explicitly and configure the SUID
  sandbox helper before running the Electron smoke test.
- The PDF text-extraction test no longer assumes the built-in extractor when
  `pdftotext` is present on the runner.
- Packaging: local and CI builds no longer attempt implicit publishing
  (`--publish never`); releases are published explicitly by the Release
  workflow.
- Linux `.deb` packaging declares a maintainer address.

### Changed

- Documentation records the green Windows/Linux/macOS CI matrix.
- Added a roadmap and release notes for this version.

## [1.0.0] - 2026-12-05

First release.

### Added

- Universal File Converter with an explicit capability registry for TXT,
  Markdown, HTML, DOCX, PDF, RTF, ODT, CSV and JSON, batch conversion,
  drag-and-drop, progress reporting, per-file errors and collision-safe output.
- Optional Pandoc, LibreOffice and `pdftotext` engines, detected at runtime
  with install hints. The app is fully functional without them.
- PDF Workshop: merge, split, extract, rotate, reorder, delete, best-effort
  compression, text watermark and text extraction, with a read-only preview.
- Image Toolkit: PNG, JPEG, WebP and BMP conversion, resize, compress, rotate
  and crop, batch processing and a built-in cross-platform BMP codec.
- Bulk File Renamer with find/replace, regular expressions, affixes,
  sequential numbering, date naming, case and extension changes, preview,
  conflict detection, two-phase apply with rollback and undo of the last run.
- JSON Studio with formatting, minification, validation with line/column
  errors, syntax highlighting, structural comparison, copy and save.
- Text Toolkit with cleanup, whitespace removal, deduplication, sorting,
  case changes, live counts, find/replace, Base64 and line numbering.
- System Check page, Settings, favorites, recently used tools, tool search
  (Ctrl+K), dark and light themes.
- Hardened Electron setup: context isolation, sandboxed preload, no renderer
  Node integration, validated IPC, per-session path authorization, CSP and
  denied permissions.
- Synthetic test fixtures and automated suites for conversion, PDF, images,
  renaming, path safety, settings and shared utilities.
- `install.bat` / `install.sh`, dependency verification, packaging scripts and
  documentation.
- Windows NSIS installer and portable executable builds.

### Known limitations

- No OCR; scanned PDFs without a text layer cannot be text-extracted.
- Encrypted/password-protected PDFs cannot be modified or read.
- Built-in conversion preserves text and basic structure, not complex layout.
- Generated PDFs use Noto Sans (Latin/Greek/Cyrillic); CJK glyphs are limited.
- Rename undo keeps only the most recent operation.
- Windows builds are manually verified; Linux and macOS are covered by the CI
  matrix configuration.
