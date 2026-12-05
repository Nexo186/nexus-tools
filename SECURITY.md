# Security policy

## Supported versions

Security fixes are provided for the latest release (currently 1.x).

## Reporting a vulnerability

Please do **not** open a public issue for a security problem.

Use GitHub's private vulnerability reporting on this repository
("Security" tab → "Report a vulnerability"), or contact the maintainer
through the repository owner's GitHub profile. Include:

- the affected version and platform;
- steps to reproduce;
- impact (for example, can it read/write files outside authorized paths?);
- any suggested fix.

You can expect an acknowledgement within a few days. Please allow time for a
fix before public disclosure.

## Security model

NEXUS Tools is a local-first Electron application:

- Renderer: context isolation on, sandbox on, Node integration off,
  `webviewTag` off, navigation and new windows denied, permissions denied.
- Preload: exposes only the explicit `window.nexus` API.
- IPC: every handler verifies the sender origin and validates the payload with
  a Zod schema.
- Filesystem: only paths chosen through native dialogs or drag and drop are
  authorized for the session (`PathAuthorizer`).
- Processing: files are size-capped, outputs are written atomically into
  user-selected folders, source files are never modified, and HTML is stripped
  of active content before conversion.
- No network access is required for normal operation; no file contents are
  transmitted.

Out of scope for this policy: an attacker with full local access to the
machine or to the user's session, unsigned builds modified after release, and
issues that require running untrusted code inside the renderer.
