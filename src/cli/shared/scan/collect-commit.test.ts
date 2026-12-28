import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";

import { openCatalog } from "../catalog.ts";
import type { Collector } from "../collectors.ts";
import { createFilePurposes } from "../file-purposes.ts";
import { commitFile, git } from "../git-repo-fixture.ts";
import { collectCommit } from "./collect-commit.ts";

class StubError extends Schema.TaggedError<StubError>()("StubError", {}) {
  override get message(): string {
    return "no luck";
  }
}

const collectorOf = (
  name: string,
  strategy: Collector["strategy"],
  collect: Collector["collect"],
): Collector => ({
  name,
  description: name,
  version: "1",
  strategy,
  defaultSampling: "all",
  collect,
  normalize: () => [],
});

// No built-in collector asks for a worktree, so only this test runs that path.
it.effect("runs every collector, whatever another one's failure", () => {
  const repoRoot = mkdtempSync(path.join(os.tmpdir(), "repo-dive-commit-"));

  return Effect.gen(function* () {
    git(repoRoot, ["init", "-b", "main"]);
    const sha = commitFile(repoRoot, "a.txt", "Add a.txt");
    const catalog = yield* openCatalog({
      repoRoot,
      catalogPath: path.join(repoRoot, ".repo-dive"),
    });

    const collectors = [
      collectorOf("in-worktree", "worktree", ({ worktreePath }) =>
        Effect.succeed({
          checkedOut:
            worktreePath !== undefined &&
            existsSync(path.join(worktreePath, "a.txt")),
        }),
      ),
      collectorOf("broken", "tree", () => Effect.fail(new StubError())),
      collectorOf("direct", "log", ({ worktreePath }) =>
        Effect.succeed({ checkedOut: worktreePath !== undefined }),
      ),
    ];
    const collect = collectCommit({
      context: {
        catalog,
        cacheKeyOf: () => "key",
        filePurposes: createFilePurposes({
          skipBuiltInRules: false,
          rules: [],
        }),
        force: false,
      },
      sha,
      collectors,
      track: (_label, effect) => effect,
    });

    const failures = [
      `Collector broken failed on ${sha.slice(0, 10)}: no luck`,
    ];
    expect(yield* collect).toStrictEqual({ run: 2, skipped: 0, failures });
    // What succeeded is kept, and what failed is tried again.
    expect(yield* collect).toStrictEqual({ run: 0, skipped: 2, failures });

    const outputOf = (collectorName: string) =>
      readFileSync(
        path.join(
          catalog.rootPath,
          "commits",
          sha,
          collectorName,
          "output.json",
        ),
        "utf8",
      );
    expect(outputOf("in-worktree")).toBe('{"checkedOut":true}');
    expect(outputOf("direct")).toBe('{"checkedOut":false}');
  }).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        rmSync(repoRoot, { recursive: true, force: true });
      }),
    ),
    Effect.provide(NodeServices.layer),
  );
});
