# Releasing NEXUS Tools

NEXUS Tools uses [Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH`.

- **MAJOR** – breaking changes to the IPC bridge, settings format or tool contracts.
- **MINOR** – new tools or user-visible features.
- **PATCH** – fixes and small improvements.

## Checklist

1. Ensure the working tree is clean and `main` is up to date.
2. Update the version in `package.json` (and `package-lock.json` via
   `npm install --package-lock-only`).
3. Move the `[Unreleased]` entries in `CHANGELOG.md` into a new
   `## [x.y.z] - YYYY-MM-DD` section and update the links at the bottom.
4. Run the full verification:

   ```sh
   npm run verify
   ```

   This checks dependencies, lints, runs the automated suites and launches the
   Electron smoke test.
5. Build installers for the target platforms:

   ```sh
   npm run dist:win
   npm run dist:linux
   npm run dist:mac
   ```

   Building on the target OS is strongly recommended. Output goes to
   `release/`.
6. Generate checksums for the installers:

   ```powershell
   Get-ChildItem release -File -Include *.exe,*.AppImage,*.deb,*.dmg |
     Get-FileHash -Algorithm SHA256 |
     ForEach-Object { "$($_.Hash.ToLower())  $([IO.Path]::GetFileName($_.Path))" } |
     Set-Content release/SHA256SUMS.txt
   ```

   On Unix: `cd release && sha256sum *.AppImage *.deb *.dmg > SHA256SUMS.txt`.
7. Commit the version and changelog changes, then tag:

   ```sh
   git add package.json package-lock.json CHANGELOG.md
   git commit -m "chore(release): vx.y.z"
   git tag vx.y.z
   git push origin main --tags
   ```

8. Publish the release:

   ```sh
   gh release create vx.y.z release/*.exe release/SHA256SUMS.txt \
     --title "NEXUS Tools x.y.z" --notes-file <notes.md>
   ```

   To build Linux and macOS installers too, run the **Release** workflow from
   the Actions tab with the pushed tag as input. It builds on Windows, Linux
   and macOS, regenerates `SHA256SUMS.txt` and updates the release for that tag.

## Notes

- Only attach artifacts you built from the tagged commit.
- The Release workflow is deliberately `workflow_dispatch`-only so a tag push
  never races with a manually verified release.
- Release assets are not stored in git; `release/` is ignored.

## Post-release

- Verify the release page has the expected assets and checksums.
- Install the published build on a clean machine and open each tool once.
- Announce notable changes.
