import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { pathExists } from "./path-exists.ts";

it.effect("pathExists answers like existsSync", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "repo-dive-exists-"));
  return Effect.gen(function* () {
    const filePath = path.join(dir, "file.txt");
    writeFileSync(filePath, "x", "utf8");

    expect(yield* pathExists(dir)).toBe(true);
    expect(yield* pathExists(filePath)).toBe(true);
    expect(yield* pathExists(path.join(dir, "missing"))).toBe(false);
    // `fs.exists` fails here (ENOTDIR); existsSync and pathExists say no.
    expect(yield* pathExists(path.join(filePath, "inside"))).toBe(false);
  }).pipe(
    Effect.provide(NodeServices.layer),
    Effect.ensuring(
      Effect.sync(() => {
        rmSync(dir, { force: true, recursive: true });
      }),
    ),
  );
});
