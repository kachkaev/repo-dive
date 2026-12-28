import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { loadConfig } from "./config.ts";
import { defaultMaxInCharts } from "./config/resolve-config.ts";

it.effect("loadConfig returns defaults when no config file exists", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "repo-dive-cfg-"));
  return Effect.gen(function* () {
    const resolved = yield* loadConfig(dir);
    expect(resolved.maxInCharts).toBe(defaultMaxInCharts);
  }).pipe(
    Effect.provide(NodeServices.layer),
    Effect.ensuring(
      Effect.sync(() => {
        rmSync(dir, { force: true, recursive: true });
      }),
    ),
  );
});

it.effect("loadConfig imports a .mjs config file", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "repo-dive-cfg-"));
  return Effect.gen(function* () {
    writeFileSync(
      path.join(dir, "repo-dive.config.mjs"),
      'export default { contributors: { maxInCharts: 15, aliases: [["a@x.example", "a@y.example"]] } };\n',
    );
    const resolved = yield* loadConfig(dir);
    expect(resolved.maxInCharts).toBe(15);
    expect(resolved.resolveContributor("a@y.example").canonicalEmail).toBe(
      "a@x.example",
    );
  }).pipe(
    Effect.provide(NodeServices.layer),
    Effect.ensuring(
      Effect.sync(() => {
        rmSync(dir, { force: true, recursive: true });
      }),
    ),
  );
});

it.effect(
  "loadConfig fails with a friendly message on a malformed config",
  () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "repo-dive-cfg-"));
    return Effect.gen(function* () {
      writeFileSync(
        path.join(dir, "repo-dive.config.mjs"),
        "export default { contributors: { maxInCharts: -1 } };\n",
      );
      const error = yield* Effect.flip(loadConfig(dir));
      expect(error.message).toMatch(/Invalid repo-dive config/);
    }).pipe(
      Effect.provide(NodeServices.layer),
      Effect.ensuring(
        Effect.sync(() => {
          rmSync(dir, { force: true, recursive: true });
        }),
      ),
    );
  },
);

const loadConfigFailureMessage = (configSource: string) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "repo-dive-cfg-"));
  return Effect.gen(function* () {
    writeFileSync(path.join(dir, "repo-dive.config.mjs"), configSource);
    const error = yield* Effect.flip(loadConfig(dir));
    return error.message;
  }).pipe(
    Effect.provide(NodeServices.layer),
    Effect.ensuring(
      Effect.sync(() => {
        rmSync(dir, { force: true, recursive: true });
      }),
    ),
  );
};

it.effect("loadConfig fails with the import error of a throwing config", () =>
  Effect.gen(function* () {
    expect(yield* loadConfigFailureMessage('throw new Error("boom");\n')).toBe(
      "Failed to load repo-dive.config.mjs: boom",
    );
  }),
);

it.effect("loadConfig fails on a config without a default export", () =>
  Effect.gen(function* () {
    expect(yield* loadConfigFailureMessage("export const config = {};\n")).toBe(
      "Invalid repo-dive config: repo-dive.config.mjs must `export default defineConfig(...)`.",
    );
  }),
);
