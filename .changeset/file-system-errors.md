---
"repo-dive": patch
---

Report file-system failures with their reason and path.
A catalog, index, ignore-file or report file that cannot be read or written now fails with, for example, `PermissionDenied: FileSystem.writeFile (/path/to/file)` rather than a message starting `An error occurred in Effect.tryPromise`; a failure with no specific reason, such as a full disk, still includes the system's explanation.
A catalog file that is not valid JSON now names itself.
The dashboard server also no longer crashes on a request for a folder or for a malformed URL such as `//`.
