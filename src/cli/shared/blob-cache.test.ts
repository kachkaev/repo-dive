import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { expect, test } from "@effect/vitest";

import { closeBlobCache, getBlobCache } from "./blob-cache.ts";

test("closeBlobCache folds the write-ahead log back into the cache file", () => {
  const catalogPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-cache-"));
  const cacheFile = path.join(catalogPath, "cache", "blob-cache.sqlite");
  try {
    getBlobCache(catalogPath).setMany("test", "v1", new Map([["a", "1"]]));
    expect(existsSync(`${cacheFile}-wal`)).toBe(true);

    closeBlobCache(catalogPath);
    expect(existsSync(`${cacheFile}-wal`)).toBe(false);
    expect(existsSync(`${cacheFile}-shm`)).toBe(false);

    // The next lookup reopens the cache and still finds what was written.
    expect(getBlobCache(catalogPath).getMany("test", "v1", ["a"])).toEqual(
      new Map([["a", "1"]]),
    );
  } finally {
    closeBlobCache(catalogPath);
    rmSync(catalogPath, { force: true, recursive: true });
  }
});
