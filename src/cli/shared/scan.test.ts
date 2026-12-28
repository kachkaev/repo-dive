import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { git } from "./git-repo-fixture.ts";
import { runScan } from "./scan.ts";

// SQLite keeps `-wal` and `-shm` files beside a database until the last
// connection closes, and a process that ends through `process.exit` (as
// `runMain` does after a signal or a failure) never closes it.
it.effect("runScan closes the blob cache when it ends", () => {
  const repoPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-scan-"));

  return Effect.gen(function* () {
    git(repoPath, ["init", "-b", "main"]);
    writeFileSync(path.join(repoPath, "a.ts"), "// TODO: test\n");
    git(repoPath, ["add", "."]);
    git(repoPath, ["commit", "-m", "Add a.ts"]);

    yield* runScan({ repoPath, collectorNames: "todo-comments" });

    const cacheFile = path.join(
      repoPath,
      ".repo-dive",
      "cache",
      "blob-cache.sqlite",
    );
    expect(existsSync(cacheFile)).toBe(true);
    expect(existsSync(`${cacheFile}-wal`)).toBe(false);
    expect(existsSync(`${cacheFile}-shm`)).toBe(false);
  }).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        rmSync(repoPath, { recursive: true, force: true });
      }),
    ),
    Effect.provide(NodeServices.layer),
  );
});
