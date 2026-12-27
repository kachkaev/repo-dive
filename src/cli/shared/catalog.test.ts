import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { openCatalog } from "./catalog.ts";
import { defaultCatalogDirName } from "./config.ts";

const legacyCatalogDirName = ".repo-insighter";

function makeRepoRoot() {
  return mkdtempSync(path.join(os.tmpdir(), "repo-dive-catalog-"));
}

function writeCatalogManifest(repoRoot: string, dirName: string) {
  const dir = path.join(repoRoot, dirName);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, "catalog.json"),
    `${JSON.stringify({ formatVersion: 1, vcs: "git", createdAt: new Date().toISOString() })}\n`,
    "utf8",
  );
  return dir;
}

/** These cases are about the default placement; `catalog.dir` is resolve-config.test's. */
const openDefaultCatalog = (repoRoot: string) =>
  openCatalog({
    repoRoot,
    catalogPath: path.join(repoRoot, defaultCatalogDirName),
  });

const cleanup = (repoRoot: string) =>
  Effect.sync(() => {
    rmSync(repoRoot, { recursive: true, force: true });
  });

it.effect("openCatalog scaffolds a self-ignoring catalog", () => {
  const repoRoot = makeRepoRoot();

  return Effect.gen(function* () {
    const catalog = yield* openDefaultCatalog(repoRoot);

    expect(catalog.rootPath).toBe(path.join(repoRoot, defaultCatalogDirName));
    expect(existsSync(path.join(catalog.rootPath, "catalog.json"))).toBe(true);
    expect(existsSync(path.join(catalog.rootPath, ".gitignore"))).toBe(true);
  }).pipe(
    Effect.ensuring(cleanup(repoRoot)),
    Effect.provide(NodeServices.layer),
  );
});

it.effect(
  "openCatalog keeps a .gitignore already sitting in a configured dir",
  () => {
    const repoRoot = makeRepoRoot();

    return Effect.gen(function* () {
      const catalogPath = path.join(repoRoot, "existing-dir");
      mkdirSync(catalogPath, { recursive: true });
      writeFileSync(path.join(catalogPath, ".gitignore"), "custom\n", "utf8");

      const catalog = yield* openCatalog({ repoRoot, catalogPath });

      expect(existsSync(path.join(catalog.rootPath, "catalog.json"))).toBe(
        true,
      );
      expect(readFileSync(path.join(catalogPath, ".gitignore"), "utf8")).toBe(
        "custom\n",
      );
    }).pipe(
      Effect.ensuring(cleanup(repoRoot)),
      Effect.provide(NodeServices.layer),
    );
  },
);

it.effect("openCatalog points at a catalog left by the former name", () => {
  const repoRoot = makeRepoRoot();

  return Effect.gen(function* () {
    writeCatalogManifest(repoRoot, legacyCatalogDirName);

    const error = yield* Effect.flip(openDefaultCatalog(repoRoot));
    expect(error.message).toMatch(/left by repo-insighter/);
    // Bailing out must not leave a half-made catalog that hides the old one.
    expect(existsSync(path.join(repoRoot, defaultCatalogDirName))).toBe(false);
  }).pipe(
    Effect.ensuring(cleanup(repoRoot)),
    Effect.provide(NodeServices.layer),
  );
});

it.effect(
  "openCatalog ignores the former name once the catalog is renamed",
  () => {
    const repoRoot = makeRepoRoot();

    return Effect.gen(function* () {
      writeCatalogManifest(repoRoot, legacyCatalogDirName);
      writeCatalogManifest(repoRoot, defaultCatalogDirName);

      const catalog = yield* openDefaultCatalog(repoRoot);
      expect(catalog.rootPath).toBe(path.join(repoRoot, defaultCatalogDirName));
    }).pipe(
      Effect.ensuring(cleanup(repoRoot)),
      Effect.provide(NodeServices.layer),
    );
  },
);
