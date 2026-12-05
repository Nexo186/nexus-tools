# Test data

Everything in this directory is **synthetic**. No personal documents, photos or
other user files are used as test material.

`generated/` is produced by:

```sh
npm run fixtures
```

The fixtures include valid TXT, Markdown, HTML, RTF, CSV, JSON, DOCX, ODT, PDF
and image files, plus deliberately corrupted and unsupported files. Tests must
never read outside this directory or the OS temporary directory they create.

The generated directory is ignored by git; the generator is the source of
truth and keeps the fixtures reproducible.
