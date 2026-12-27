import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";

import { openCatalog } from "../catalog.ts";
import type { Collector } from "../collectors.ts";
import { createFilePurposes } from "../file-purposes.ts";
import { collectBatch } from "./collect-batch.ts";

class StubError extends Schema.TaggedError<StubError>()("StubError", {}) {
  override get message(): string {
    return "git went away";
  }
}

const collectorOf = (
  batch: NonNullable<Collector["collectBatch"]>,
): Collector => ({
  name: "stub",
  description: "Stub",
  version: "1",
  strategy: "log",
  defaultSampling: "all",
  collect: () => Effect.succeed("collected one by one"),
  collectBatch: batch,
  normalize: () => [],
});

/** Runs `collector`'s batch over commits `a` and `b`, in a catalog of its own. */
const withBatchRunner = <A, E, R>(
  use: (
    runBatch: (
      collector: Collector,
      force?: boolean,
    ) => ReturnType<typeof collectBatch>,
  ) => Effect.Effect<A, E, R>,
) => {
  const repoRoot = mkdtempSync(path.join(os.tmpdir(), "repo-dive-batch-"));

  return Effect.gen(function* () {
    const catalog = yield* openCatalog({
      repoRoot,
      catalogPath: path.join(repoRoot, ".repo-dive"),
    });
    return yield* use((collector, force = false) => {
      const shas = new Set(["a", "b"]);
      return collectBatch({
        context: {
          catalog,
          cacheKeyOf: () => "key",
          filePurposes: createFilePurposes({
            skipBuiltInRules: false,
            rules: [],
          }),
          force,
        },
        plan: { collector, policy: "all", planned: shas, shas },
        progress: { log: () => Effect.void, track: (_label, effect) => effect },
      });
    });
  }).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        rmSync(repoRoot, { recursive: true, force: true });
      }),
    ),
    Effect.provide(NodeServices.layer),
  );
};

it.effect("leaves the commits a batch had no output for", () =>
  withBatchRunner((runBatch) =>
    Effect.gen(function* () {
      const collector = collectorOf(() => Effect.succeed(new Map([["a", 1]])));

      expect(yield* runBatch(collector)).toStrictEqual({
        run: 1,
        skipped: 0,
        failures: [],
        remaining: new Set(["b"]),
      });
      // Only what is still missing is asked for again, unless forced.
      expect(yield* runBatch(collector)).toMatchObject({ skipped: 1 });
      expect(yield* runBatch(collector, true)).toMatchObject({ skipped: 0 });
    }),
  ),
);

it.effect("leaves every commit when the batch fails, and says why", () =>
  withBatchRunner((runBatch) =>
    Effect.gen(function* () {
      const collector = collectorOf(() => Effect.fail(new StubError()));

      expect(yield* runBatch(collector)).toStrictEqual({
        run: 0,
        skipped: 0,
        failures: ["Batch stub: git went away"],
        remaining: new Set(["a", "b"]),
      });
    }),
  ),
);
