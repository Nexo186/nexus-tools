# NEXUS Tauri prototype

An experimental [Tauri 2](https://tauri.app) shell for NEXUS Tools.

The point of this prototype is to keep the existing web UI (HTML/CSS/JS) while
replacing Electron with a Rust host and the system WebView2. It is **not** a
replacement for the shipped Electron app yet.

## Scope

Implemented:

- NEXUS-style shell: sidebar, top bar, Home / Text Toolkit / JSON Studio / About.
- **Text Toolkit**: edit text, live character/word/line counts, uppercase,
  lowercase, title case, cleanup, duplicate-line removal, line sorting,
  output pane and copy-to-clipboard.
- **JSON Studio**: format, minify and validate JSON with error locations,
  output pane and copy-to-clipboard.
- Rust commands with native file dialogs (`rfd`): pick a text/JSON file,
  read it safely (size-capped), save to a chosen path.
- Local only: no network, accounts or telemetry.

Not ported yet:

- Office (documents, spreadsheets, presentations).
- File converter, PDF workshop, image toolkit, bulk renamer.
- Settings, recent files, dependency checking.
- Packaging, installers, auto-update.

## Requirements

- Rust stable.
- Windows 10/11 with WebView2 (present by default on Windows 11).
- On this machine the project was built with the **GNU** toolchain
  (`x86_64-pc-windows-gnu` + MinGW-w64). Tauri officially targets MSVC, but the
  GNU build compiled, linked and ran successfully here. For an official build,
  install the Microsoft C++ Build Tools and use the MSVC toolchain.

## Build and run

From this folder:

```powershell
cd src-tauri
cargo run
```

If `cargo` is not on PATH in the current shell:

```powershell
$env:Path = "D:\tools\mingw-toolchain\mingw64\bin;$env:USERPROFILE\.cargo\bin;$env:Path"
```

The web assets in `ui/` are embedded at compile time by
`tauri::generate_context!()` (see `src-tauri/tauri.conf.json`,
`build.frontendDist = "../ui"`).

## Layout

```
ui/index.html        shell and pages
ui/styles.css        NEXUS dark theme
ui/app.js            page routing, text/JSON tools, Tauri invoke calls
src-tauri/src/main.rs    pick_file / read_file / save_file commands
src-tauri/tauri.conf.json
src-tauri/capabilities/default.json
```

## Verification performed

- `cargo build` succeeded with the GNU toolchain.
- Launched the app, connected to the WebView2 DevTools endpoint and verified:
  - the page loads (`http://tauri.localhost/`);
  - `window.__TAURI__` and `invoke` exist;
  - the Rust `read_file` command returns file contents;
  - the JSON formatter and text uppercase actions update the DOM.

No installer was produced from this branch.
