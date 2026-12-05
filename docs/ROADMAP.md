# Roadmap

NEXUS Tools is deliberately a small, dependable toolbox. The priority is
quality of the existing tools over the number of tools.

## Next milestones (in order)

1. **Real-world usability testing** – use each tool on ordinary documents,
   collect friction points and fix them before adding features.
2. **Conversion compatibility improvements** – more formats, better fidelity
   when external engines are installed, clearer per-path limitations.
3. **Performance and large-file handling** – streaming where possible,
   memory ceilings, progress for very large documents and archives.
4. **Better error diagnostics** – actionable messages, copyable diagnostics
   and per-file failure details.
5. **Plugin architecture** – load tool modules from a signed/local plugin
   folder without touching the application shell.
6. **Automation workflows** – chain operations into repeatable pipelines.

## Automation engine (design sketch)

The long-term goal is a local automation engine:

```
Watch folder -> Convert PDF -> Compress -> Rename -> Move to output
```

Design constraints:

- everything runs locally; no document ever leaves the machine;
- every step is an existing tool module behind a stable interface;
- workflows are plain JSON files that can be inspected and versioned;
- destructive steps require explicit confirmation and produce an undo log;
- a dry-run preview shows exactly which files would be affected;
- failures stop the pipeline (or are retried per policy) and are reported
  per file, never silently swallowed.

The modular tool contract in [ARCHITECTURE.md](ARCHITECTURE.md) is the
foundation for this: a workflow step is just a tool call with validated input.

## Explicit non-goals

- Cloud processing, accounts or online conversion services.
- Automatically scanning personal folders.
- Bundling heavyweight frameworks.
- Collecting telemetry.

## How to influence the roadmap

Open an issue describing the real task you want to accomplish, not just the
feature name. Concrete workflows and sample (synthetic) documents are the most
useful input.
