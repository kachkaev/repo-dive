import { Effect } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { getBlobCache } from "../../blob-cache.ts";
import { runCommandBytes, type TreeBlob } from "../../git.ts";

/**
 * Lockfiles and manifests can be large (multi-megabyte in big monorepos), so
 * this cap is far more generous than the source-scanner's 2 MiB.
 */
const maxBlobBytes = 32 * 1024 * 1024;

const decoder = new TextDecoder("utf-8", { fatal: false });
const newline = 10;

/**
 * Reads blob contents in one `git cat-file --batch` subprocess, keyed by blob
 * sha. Mirrors the framing parser in {@link ./tree-scan.ts} but with a larger
 * blob cap, since it targets whole lockfiles rather than source files.
 */
const fetchBlobContents = (
  repoRoot: string,
  blobShas: readonly string[],
): Effect.Effect<
  Map<string, string>,
  Error,
  ChildProcessSpawner.ChildProcessSpawner
> =>
  blobShas.length === 0
    ? Effect.succeed(new Map())
    : runCommandBytes("git", ["-C", repoRoot, "cat-file", "--batch"], {
        input: `${blobShas.join("\n")}\n`,
      }).pipe(
        Effect.map((bytes) => {
          // Framing: "<sha> <type> <size>\n<size bytes>\n", or "<sha> missing\n".
          const contents = new Map<string, string>();
          let offset = 0;
          while (offset < bytes.length) {
            let headerEnd = offset;
            while (headerEnd < bytes.length && bytes[headerEnd] !== newline) {
              headerEnd += 1;
            }
            const header = decoder.decode(bytes.subarray(offset, headerEnd));
            offset = headerEnd + 1;
            const [sha = "", type = "", sizeRaw = ""] = header.split(" ", 3);
            if (!sha || type === "missing") {
              continue;
            }
            const size = Number(sizeRaw);
            if (!Number.isSafeInteger(size)) {
              continue;
            }
            if (type === "blob" && size <= maxBlobBytes) {
              contents.set(
                sha,
                decoder.decode(bytes.subarray(offset, offset + size)),
              );
            }
            offset += size + 1; // skip content and its trailing newline
          }
          return contents;
        }),
      );

/**
 * Parsed results memo shared across commits within one process (see the twin
 * in {@link ./tree-scan.ts}). Successive commits usually share their lockfiles
 * verbatim, so this keeps repeated scans off the hot path. Commits are scanned
 * concurrently and any of them may clear it, so a scan reads it only before it
 * waits on `git cat-file`, never after.
 */
const parsedMemo = new Map<string, unknown>();
const parsedMemoCapacity = 10_000;

/**
 * Computes a content-derived result for every tree file matching `include`,
 * caching per blob: a lockfile that never changed across a range of commits is
 * parsed once, not once per commit. Unlike {@link ./tree-scan.ts} this selects
 * files by path (lockfiles/manifests, not the whole source tree) and hands the
 * file path to `scanContent`.
 */
export const scanTreeFilesWithBlobCache = Effect.fnUntraced(function* ({
  repoRoot,
  catalogPath,
  listTree,
  collectorName,
  cacheKey,
  include,
  scanContent,
}: {
  readonly repoRoot: string;
  readonly catalogPath: string;
  /** The commit's tree listing (see {@link CollectContext.listTree}). */
  readonly listTree: () => Effect.Effect<
    readonly TreeBlob[],
    Error,
    ChildProcessSpawner.ChildProcessSpawner
  >;
  readonly collectorName: string;
  /** The collector's cache fingerprint (see {@link CollectContext.cacheKey}). */
  readonly cacheKey: string;
  readonly include: (filePath: string) => boolean;
  /** Pure per-file scan; its JSON-encoded result is what gets cached. */
  readonly scanContent: (content: string, filePath: string) => unknown;
}): Effect.fn.Return<
  Array<{ filePath: string; result: unknown }>,
  Error,
  ChildProcessSpawner.ChildProcessSpawner
> {
  const blobs = (yield* listTree()).filter((blob) => include(blob.filePath));
  const cache = getBlobCache(catalogPath);

  const memoKey = (blobSha: string) =>
    `${collectorName}:${cacheKey}:${blobSha}`;
  if (parsedMemo.size > parsedMemoCapacity) {
    parsedMemo.clear();
  }

  // This call's results by blob sha, kept apart from the shared memo.
  const found = new Map<string, unknown>();
  const remember = (blobSha: string, result: unknown) => {
    found.set(blobSha, result);
    parsedMemo.set(memoKey(blobSha), result);
  };

  const unseenShas = new Set<string>();
  for (const { blobSha } of blobs) {
    if (parsedMemo.has(memoKey(blobSha))) {
      found.set(blobSha, parsedMemo.get(memoKey(blobSha)));
    } else {
      unseenShas.add(blobSha);
    }
  }

  // Second level: the on-disk cache survives across runs.
  const unseen = [...unseenShas];
  const cachedRaw = cache.getMany(collectorName, cacheKey, unseen);
  for (const [blobSha, raw] of cachedRaw) {
    remember(blobSha, JSON.parse(raw));
  }

  // Third level: read and scan blobs nobody has ever seen. A blob's parse
  // depends only on its content, so the first path it appears under wins.
  const missing = unseen.filter((blobSha) => !cachedRaw.has(blobSha));
  if (missing.length > 0) {
    const firstPathOf = new Map<string, string>();
    for (const blob of blobs) {
      if (!firstPathOf.has(blob.blobSha)) {
        firstPathOf.set(blob.blobSha, blob.filePath);
      }
    }
    const contents = yield* fetchBlobContents(repoRoot, missing);
    const fresh = new Map<string, string>();
    for (const [blobSha, content] of contents) {
      const result = scanContent(content, firstPathOf.get(blobSha) ?? "");
      // `scanContent` returns undefined for a matched file it can't make sense
      // of (e.g. a package.json that isn't a JSON object). JSON.stringify of
      // undefined is undefined, which cannot be persisted — and would fail the
      // whole batch write — so store "null": the miss stays cached (not
      // re-scanned every run) and reads back as a skip downstream.
      fresh.set(
        blobSha,
        result === undefined ? "null" : JSON.stringify(result),
      );
      remember(blobSha, result);
    }
    cache.setMany(collectorName, cacheKey, fresh);
  }

  const results: Array<{ filePath: string; result: unknown }> = [];
  for (const blob of blobs) {
    // A blob `cat-file` did not return has no entry and is left out.
    if (found.has(blob.blobSha)) {
      results.push({
        filePath: blob.filePath,
        result: found.get(blob.blobSha),
      });
    }
  }
  return results;
});
