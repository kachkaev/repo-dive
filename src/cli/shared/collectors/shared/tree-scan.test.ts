import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { getBlobCache } from "../../blob-cache.ts";
import { listTreeBlobs, type TreeBlob } from "../../git.ts";
import { git } from "../../git-repo-fixture.ts";
import { scanTreeWithBlobCache } from "./tree-scan.ts";

// A matched file whose scan yields undefined (e.g. a package.json that isn't a
// JSON object) must not break the blob-cache write — JSON.stringify(undefined)
// is undefined, which cannot be bound to SQLite and used to fail the batch.
it.effect(
  "scanTreeWithBlobCache caches an undefined scan result without failing",
  () => {
    const repoPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-ts-"));

    return Effect.gen(function* () {
      git(repoPath, ["init", "-b", "main"]);
      writeFileSync(
        path.join(repoPath, "package.json"),
        JSON.stringify({ dependencies: { a: "^1" } }),
      );
      // Valid JSON, but an array — the kind of package.json a scan skips.
      mkdirSync(path.join(repoPath, "fixture"));
      writeFileSync(path.join(repoPath, "fixture", "package.json"), "[]");
      git(repoPath, ["add", "."]);
      git(repoPath, ["commit", "-m", "Add manifests"]);
      const sha = git(repoPath, ["rev-parse", "HEAD"]);

      const catalogPath = path.join(repoPath, ".repo-dive");
      const results = yield* scanTreeWithBlobCache({
        repoRoot: repoPath,
        catalogPath,
        listTree: () => listTreeBlobs(repoPath, sha),
        collectorName: "test",
        cacheKey: "v1",
        include: (filePath) => filePath.endsWith("package.json"),
        maxBlobBytes: 1024,
        scanContent: (content) => {
          const parsed: unknown = JSON.parse(content);
          return typeof parsed === "object" &&
            parsed !== null &&
            !Array.isArray(parsed)
            ? { ok: true }
            : undefined;
        },
      });

      const byPath = new Map(
        results.map((file) => [file.filePath, file.result]),
      );
      expect(byPath.get("package.json")).toStrictEqual({ ok: true });
      // The skipped file still appears (as a non-record), and the run persisted a
      // cache entry for it rather than throwing.
      expect(byPath.has("fixture/package.json")).toBe(true);
      expect(byPath.get("fixture/package.json")).toBeUndefined();
      const skippedSha = git(repoPath, [
        "rev-parse",
        "HEAD:fixture/package.json",
      ]);
      expect(
        getBlobCache(catalogPath).getMany("test", "v1", [skippedSha]),
      ).toStrictEqual(new Map([[skippedSha, "null"]]));
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          rmSync(repoPath, { recursive: true, force: true });
        }),
      ),
      Effect.provide(NodeServices.layer),
    );
  },
);

// Too large a file is left out of the results rather than returned as empty.
it.effect("scanTreeWithBlobCache leaves out files over the blob cap", () => {
  const repoPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-ts-"));

  return Effect.gen(function* () {
    git(repoPath, ["init", "-b", "main"]);
    writeFileSync(path.join(repoPath, "at-cap.txt"), "12345");
    writeFileSync(path.join(repoPath, "over-cap.txt"), "123456");
    git(repoPath, ["add", "."]);
    git(repoPath, ["commit", "-m", "Add files"]);
    const sha = git(repoPath, ["rev-parse", "HEAD"]);

    const results = yield* scanTreeWithBlobCache({
      repoRoot: repoPath,
      catalogPath: path.join(repoPath, ".repo-dive"),
      listTree: () => listTreeBlobs(repoPath, sha),
      collectorName: "test",
      cacheKey: "v1",
      include: () => true,
      maxBlobBytes: 5,
      scanContent: (content, filePath) => ({ content, filePath }),
    });

    expect(results).toStrictEqual([
      {
        filePath: "at-cap.txt",
        result: { content: "12345", filePath: "at-cap.txt" },
      },
    ]);
  }).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        rmSync(repoPath, { recursive: true, force: true });
      }),
    ),
    Effect.provide(NodeServices.layer),
  );
});

const fakeSha = (index: number) => String(index).padStart(40, "f");
const blob = (blobSha: string, filePath: string): TreeBlob => ({
  blobSha,
  filePath,
  sizeBytes: 1,
});

// Commits are scanned concurrently and share the parsed results memo, which a
// call clears once it is past capacity. A call waiting on
// `git cat-file` must still return the hits it found before another call
// cleared the memo.
it.effect(
  "scanTreeWithBlobCache keeps its results when a concurrent call clears the memo",
  () => {
    const repoPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-ts-"));

    return Effect.gen(function* () {
      git(repoPath, ["init", "-b", "main"]);
      writeFileSync(path.join(repoPath, "package.json"), "{}");
      git(repoPath, ["add", "."]);
      git(repoPath, ["commit", "-m", "Add manifest"]);
      const sha = git(repoPath, ["rev-parse", "HEAD"]);
      const [real] = yield* listTreeBlobs(repoPath, sha);
      expect(real).toBeDefined();

      const catalogPath = path.join(repoPath, ".repo-dive");
      const capacity = 10;
      // Every fake blob is already in the on-disk cache, so only `real` is
      // ever read from git.
      getBlobCache(catalogPath).setMany(
        "test",
        "v1",
        new Map(
          Array.from({ length: capacity + 1 }, (_, index) => [
            fakeSha(index),
            JSON.stringify({ index }),
          ]),
        ),
      );
      const scan = (blobs: readonly TreeBlob[], memoCapacity = capacity) =>
        scanTreeWithBlobCache({
          repoRoot: repoPath,
          catalogPath,
          listTree: () => Effect.succeed(blobs),
          collectorName: "test",
          cacheKey: "v1",
          include: () => true,
          maxBlobBytes: 1024,
          memoCapacity,
          scanContent: () => ({ real: true }),
        });
      const fakeBlobs = (count: number) =>
        Array.from({ length: count }, (_, index) =>
          blob(fakeSha(index), `fake-${String(index)}`),
        );

      // Push the memo past capacity so the next call empties it, whatever
      // earlier tests left there, then fill it to exactly its capacity.
      yield* scan(fakeBlobs(capacity + 1));
      yield* scan([]);
      yield* scan(fakeBlobs(capacity));

      const [results] = yield* Effect.all(
        [
          // A memo hit, a disk cache hit that takes the memo past capacity,
          // and a blob that makes this call wait on `git cat-file`.
          scan([
            blob(fakeSha(0), "memo-hit"),
            blob(fakeSha(capacity), "disk-hit"),
            blob(real?.blobSha ?? "", "real"),
          ]),
          // Starts while the first call waits on git, and clears the memo.
          scan([]),
        ],
        { concurrency: "unbounded" },
      );
      expect(results.map((file) => file.filePath).toSorted()).toStrictEqual([
        "disk-hit",
        "memo-hit",
        "real",
      ]);

      // Only a cleared memo lets a changed cache entry through. This scan never
      // clears it, so it fails if the second call above did not.
      getBlobCache(catalogPath).setMany(
        "test",
        "v1",
        new Map([[fakeSha(0), JSON.stringify("changed")]]),
      );
      expect(yield* scan(fakeBlobs(1), Infinity)).toStrictEqual([
        { filePath: "fake-0", result: "changed" },
      ]);
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          rmSync(repoPath, { recursive: true, force: true });
        }),
      ),
      Effect.provide(NodeServices.layer),
    );
  },
);
