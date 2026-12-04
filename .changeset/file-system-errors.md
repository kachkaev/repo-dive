---
"repo-dive": patch
---

Report file-system failures with their reason and path.
A catalog, config or report file that cannot be read or written now fails with, for example, `PermissionDenied: FileSystem.writeFile (/path/to/file)` rather than a message starting `An error occurred in Effect.tryPromise`.
