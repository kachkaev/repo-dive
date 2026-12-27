import { Effect } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { getBlobCache } from "../../blob-cache.ts";
import { runCommandBytes, type TreeBlob } from "../../git.ts";

/**
 * Text this large is practically never written by hand, and every source file
 * at or past it in the example repositories turned out to be bundled or
 * vendored. Such a file still counts as a file, but none of its lines do.
 */
export const maxSourceBlobBytes = 2 * 1024 * 1024;

const decoder = new TextDecoder("utf-8", { fatal: false });
const newline = 10;

/** Reads blob contents in one `git cat-file --batch` subprocess, keyed by blob sha. */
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
            if (type === "blob") {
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
 * Parsed results memo shared across commits within one process, one map per
 * (collector, fingerprint) namespace. Successive commits share almost their
 * whole tree, so this keeps the per-commit work proportional to what changed
 * rather than to the tree size. Commits are scanned concurrently and any of
 * them may clear a map, so a scan reads it only before it waits on
 * `git cat-file`, never after.
 */
const parsedMemos = new Map<string, Map<string, unknown>>();
const defaultMemoCapacity = 200_000;

/**
 * Stands in for a result equal to the collector's `emptyResult`: such a file
 * contributes nothing to the commit's totals, so it is left out of the results
 * instead of being merged in as zeros — most files have no directives or TODOs.
 */
const emptyMarker = Symbol("empty");

const memoFor = (namespace: string, capacity: number): Map<string, unknown> => {
  let memo = parsedMemos.get(namespace);
  if (memo === undefined) {
    memo = new Map();
    parsedMemos.set(namespace, memo);
  } else if (memo.size > capacity) {
    memo.clear();
  }
  return memo;
};

/**
 * Computes a content-derived result for every file in a commit's tree that
 * matches `include`, caching per blob: only blobs never seen before are read
 * and scanned, so a file that never changed across a range of commits is
 * scanned once, not once per commit.
 */
export const scanTreeWithBlobCache = Effect.fnUntraced(function* ({
  repoRoot,
  catalogPath,
  listTree,
  collectorName,
  cacheKey,
  include,
  maxBlobBytes,
  memoCapacity = defaultMemoCapacity,
  scanContent,
  emptyResult,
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
  /** Larger files are neither read nor returned. */
  readonly maxBlobBytes: number;
  /** How many results the in-process memo may hold before it is cleared. */
  readonly memoCapacity?: number;
  /**
   * Pure per-file scan; its JSON-encoded result is what gets cached. The result
   * is reused wherever the same content appears, so of several paths only the
   * first one in the tree is passed in.
   */
  readonly scanContent: (content: string, filePath: string) => unknown;
  /**
   * What `scanContent` returns for a file with nothing to report. Files whose
   * result encodes the same are omitted from the returned list, so a caller
   * may pass it only when such files add nothing to its totals.
   */
  readonly emptyResult?: unknown;
}): Effect.fn.Return<
  Array<{ filePath: string; result: unknown }>,
  Error,
  ChildProcessSpawner.ChildProcessSpawner
> {
  // Sizes are known up front, so a blob too large to scan is never even read: a
  // rule can make anything source, a 400 MB model file included.
  const blobs = (yield* listTree()).filter(
    (blob) => include(blob.filePath) && blob.sizeBytes <= maxBlobBytes,
  );
  const cache = getBlobCache(catalogPath);
  const memo = memoFor(`${collectorName}:${cacheKey}`, memoCapacity);
  const emptyJson =
    emptyResult === undefined ? undefined : JSON.stringify(emptyResult);

  // This call's results by blob sha, kept apart from the shared memo.
  const found = new Map<string, unknown>();
  const remember = (blobSha: string, raw: string, parsed: () => unknown) => {
    const result = raw === emptyJson ? emptyMarker : parsed();
    found.set(blobSha, result);
    memo.set(blobSha, result);
  };

  /** The first path of each blob the memo does not hold. */
  const unseenPaths = new Map<string, string>();
  for (const { blobSha, filePath } of blobs) {
    if (memo.has(blobSha)) {
      found.set(blobSha, memo.get(blobSha));
    } else if (!unseenPaths.has(blobSha)) {
      unseenPaths.set(blobSha, filePath);
    }
  }

  // Second level: the on-disk cache survives across runs.
  const unseen = unseenPaths.keys().toArray();
  const cachedRaw = cache.getMany(collectorName, cacheKey, unseen);
  for (const [blobSha, raw] of cachedRaw) {
    remember(blobSha, raw, (): unknown => JSON.parse(raw));
  }

  // Third level: read and scan blobs nobody has ever seen.
  const missing = unseen.filter((blobSha) => !cachedRaw.has(blobSha));
  if (missing.length > 0) {
    const contents = yield* fetchBlobContents(repoRoot, missing);
    const fresh = new Map<string, string>();
    for (const [blobSha, content] of contents) {
      const result = scanContent(content, unseenPaths.get(blobSha) ?? "");
      // `scanContent` returns undefined for a matched file it can't make sense
      // of (e.g. a package.json that isn't a JSON object). JSON.stringify of
      // undefined is undefined, which cannot be persisted — and would fail the
      // whole batch write — so store "null": the miss stays cached (not
      // re-scanned every run) and reads back as a skip downstream.
      const raw = result === undefined ? "null" : JSON.stringify(result);
      fresh.set(blobSha, raw);
      remember(blobSha, raw, () => result);
    }
    cache.setMany(collectorName, cacheKey, fresh);
  }

  const results: Array<{ filePath: string; result: unknown }> = [];
  for (const blob of blobs) {
    // A blob `cat-file` did not return has no entry and is left out.
    if (!found.has(blob.blobSha)) {
      continue;
    }
    const result = found.get(blob.blobSha);
    if (result !== emptyMarker) {
      results.push({ filePath: blob.filePath, result });
    }
  }
  return results;
});
