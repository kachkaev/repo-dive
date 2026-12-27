import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { expect, test } from "@effect/vitest";

import { runCli, runCliOrThrow } from "./shared/cli.ts";
import {
  commitAll,
  runGit,
  withFixtureRepo,
  withTempDirectory,
} from "./shared/temp-repo.ts";

test.concurrent("root help lists the available subcommands", async () => {
  const result = await runCli("--help");

  expect(result.status).toBe(0);
  expect(result.stdout).toMatch(/SUBCOMMANDS/);
  expect(result.stdout).toMatch(/scan/);
  expect(result.stdout).toMatch(/status/);
});

test.concurrent("scan help exposes the flags", async () => {
  const result = await runCli("scan", "--help");

  expect(result.status).toBe(0);
  expect(result.stdout).toMatch(/--repo string/);
  expect(result.stdout).toMatch(/--collectors string/);
  expect(result.stdout).toMatch(/--max-commits integer/);
});

// Every collector except `dependencies`, which the fixture repo has no
// lockfile or manifest for.
const e2eCollectors =
  "commit-meta,churn,file-types,directives,todo-comments,languages,survival";

test.concurrent(
  "scan collects snapshots into the catalog and is resumable",
  () =>
    withFixtureRepo(async (repoPath) => {
      const firstRun = await runCli(
        "scan",
        "--repo",
        repoPath,
        "--collectors",
        e2eCollectors,
      );

      expect(firstRun.status, firstRun.stderr).toBe(0);
      expect(firstRun.stdout).toContain("Scanned 2/2 commits.");
      expect(firstRun.stdout).toMatch(/Commits: 2 \(1 authors/);
      // 6 all-sampled collectors × 2 commits + survival on both monthly
      // samples (HEAD and the first commit are always anchored).
      expect(firstRun.stdout).toMatch(
        /Collector runs: 14 new, 0 already collected/,
      );

      const headSha = runGit(repoPath, "rev-parse", "HEAD").trim();
      const commitDir = path.join(repoPath, ".repo-dive", "commits", headSha);
      for (const collector of ["commit-meta", "churn", "file-types"]) {
        expect(
          existsSync(path.join(commitDir, collector, "output.json")),
          `${collector} output should exist`,
        ).toBe(true);
        expect(
          existsSync(path.join(commitDir, collector, "collector.json")),
          `${collector} sidecar should exist`,
        ).toBe(true);
      }

      const commitMeta = readFileSync(
        path.join(commitDir, "commit-meta", "output.json"),
        "utf8",
      );
      expect(commitMeta).toMatch(/"subject":"Update hello, add readme"/);
      expect(commitMeta).toMatch(/"authorEmail":"author@example\.com"/);

      const churn = readFileSync(
        path.join(commitDir, "churn", "output.json"),
        "utf8",
      );
      expect(churn).toMatch(/"filesChanged":2/);

      const fileTypes = readFileSync(
        path.join(commitDir, "file-types", "output.json"),
        "utf8",
      );
      expect(fileTypes).toMatch(/"totalFiles":2/);

      const secondRun = await runCli(
        "scan",
        "--repo",
        repoPath,
        "--collectors",
        e2eCollectors,
      );
      expect(secondRun.status, secondRun.stderr).toBe(0);
      expect(secondRun.stdout).toMatch(
        /Collector runs: 0 new, 14 already collected/,
      );
    }),
);

test.concurrent(
  "scan and index get past files an interrupted scan left half-written",
  () =>
    withFixtureRepo(async (repoPath) => {
      await runCliOrThrow(
        "scan",
        "--repo",
        repoPath,
        "--collectors",
        e2eCollectors,
      );

      const catalogPath = path.join(repoPath, ".repo-dive");
      const headSha = runGit(repoPath, "rev-parse", "HEAD").trim();
      const headDir = path.join(catalogPath, "commits", headSha);
      // What a copy of the catalog taken mid-write holds: a sidecar emptied by
      // the open-for-writing that never got its contents, beside a cut-off
      // output.
      writeFileSync(path.join(headDir, "file-types", "collector.json"), "");
      writeFileSync(path.join(headDir, "file-types", "output.json"), '{"tot');

      const secondRun = await runCli(
        "scan",
        "--repo",
        repoPath,
        "--collectors",
        e2eCollectors,
      );
      expect(secondRun.status, secondRun.stderr).toBe(0);
      expect(secondRun.stdout).toMatch(
        /Collector runs: 1 new, 13 already collected/,
      );
      expect(
        readFileSync(path.join(headDir, "file-types", "output.json"), "utf8"),
      ).toMatch(/"totalFiles":2/);
      // Writes go through a temporary file renamed into place
      expect(
        readdirSync(catalogPath, { encoding: "utf8", recursive: true }).filter(
          (entry) => entry.endsWith(".tmp"),
        ),
      ).toStrictEqual([]);

      // A scan killed between creating a collector's folder and writing into it
      rmSync(path.join(headDir, "churn"), { force: true, recursive: true });
      mkdirSync(path.join(headDir, "churn"));

      const indexRun = await runCli("index", "--repo", repoPath);
      expect(indexRun.status, indexRun.stderr).toBe(0);
      expect(indexRun.stdout).toMatch(
        /Skipped 1 incomplete outputs left by an interrupted scan\./,
      );
    }),
);

test.concurrent("status reports catalog coverage", () =>
  withFixtureRepo(async (repoPath) => {
    const beforeScan = await runCli("status", "--repo", repoPath);
    expect(beforeScan.status, beforeScan.stderr).toBe(0);
    expect(beforeScan.stdout).toMatch(/No catalog found/);

    await runCliOrThrow(
      "scan",
      "--repo",
      repoPath,
      "--collectors",
      "commit-meta",
    );

    const afterScan = await runCli("status", "--repo", repoPath);
    expect(afterScan.status, afterScan.stderr).toBe(0);
    expect(afterScan.stdout).toMatch(/commit-meta: 2\/2 commits collected/);
    expect(afterScan.stdout).toMatch(/churn: 0\/2 commits collected/);
  }),
);

test.concurrent(
  "status counts snapshot collectors against the mainline only",
  () =>
    withFixtureRepo(async (repoPath) => {
      // A foreign history absorbed by an unrelated-histories merge: three commits
      // in the log, but only the two on the first-parent chain are ever scanned
      // for snapshots.
      runGit(repoPath, "checkout", "--orphan", "foreign");
      runGit(repoPath, "rm", "-rf", ".");
      writeFileSync(path.join(repoPath, "foreign.txt"), "foreign\n");
      commitAll(repoPath, "Add foreign");
      runGit(repoPath, "checkout", "main");
      runGit(
        repoPath,
        "merge",
        "--no-ff",
        "--allow-unrelated-histories",
        "foreign",
      );

      await runCliOrThrow(
        "scan",
        "--repo",
        repoPath,
        "--collectors",
        "file-types",
      );

      const afterScan = await runCli("status", "--repo", repoPath);
      expect(afterScan.status, afterScan.stderr).toBe(0);
      expect(afterScan.stdout).toMatch(/Commits: 4/);
      // file-types is a tree collector, so its target is the mainline; commit-meta
      // reads the commit itself and stays counted against the whole log.
      expect(afterScan.stdout).toMatch(/file-types: 3\/3 commits collected/);
      expect(afterScan.stdout).toMatch(/commit-meta: 0\/4 commits collected/);
    }),
);

test.concurrent("scan rejects unknown collectors", () =>
  withFixtureRepo(async (repoPath) => {
    const result = await runCli(
      "scan",
      "--repo",
      repoPath,
      "--collectors",
      "nope",
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Unknown collector: nope/);
  }),
);

test.concurrent("scan fails gracefully outside a git repository", () =>
  withTempDirectory(async (nonRepoPath) => {
    const result = await runCli("scan", "--repo", nonRepoPath);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Not a git repository/);
  }),
);

test.concurrent(
  "scan warns about ignore files that do not cover the catalog, and ignore fixes them",
  () =>
    withFixtureRepo(async (repoPath) => {
      writeFileSync(path.join(repoPath, ".prettierignore"), "node_modules\n");
      writeFileSync(path.join(repoPath, ".gitignore"), "/node_modules/\n");
      writeFileSync(path.join(repoPath, ".dockerignore"), "node_modules\n");

      const firstScan = await runCli(
        "scan",
        "--repo",
        repoPath,
        "--collectors",
        "commit-meta",
      );
      expect(firstScan.status, firstScan.stderr).toBe(0);
      // Not .prettierignore: prettier reads .gitignore, which is about to list
      // the catalog.
      expect(firstScan.stderr).toMatch(
        /\.dockerignore, \.gitignore do not cover \.repo-dive\//,
      );

      const dryRun = await runCli("ignore", "--repo", repoPath, "--dry-run");
      expect(dryRun.status, dryRun.stderr).toBe(0);
      expect(dryRun.stdout).toMatch(/Would add \/\.repo-dive\/ to \.gitignore/);
      expect(dryRun.stdout).toMatch(
        /Not needed: \.prettierignore \(prettier reads \.gitignore as well\)/,
      );
      expect(
        readFileSync(path.join(repoPath, ".gitignore"), "utf8"),
        "--dry-run must not write",
      ).toBe("/node_modules/\n");

      const applied = await runCli("ignore", "--repo", repoPath);
      expect(applied.status, applied.stderr).toBe(0);
      expect(applied.stdout).toMatch(/Added \/\.repo-dive\/ to \.gitignore/);
      // Each file gets the entry spelled the way that file spells paths, and
      // nothing else: no heading, no blank line. The file that needs no entry
      // is left exactly as it was.
      expect(readFileSync(path.join(repoPath, ".gitignore"), "utf8")).toBe(
        "/node_modules/\n/.repo-dive/\n",
      );
      expect(readFileSync(path.join(repoPath, ".dockerignore"), "utf8")).toBe(
        "node_modules\n.repo-dive\n",
      );
      expect(readFileSync(path.join(repoPath, ".prettierignore"), "utf8")).toBe(
        "node_modules\n",
      );

      const secondScan = await runCli(
        "scan",
        "--repo",
        repoPath,
        "--collectors",
        "commit-meta",
      );
      expect(secondScan.status, secondScan.stderr).toBe(0);
      expect(secondScan.stderr).not.toMatch(/do not cover/);
    }),
);

test.concurrent(
  "a catalog configured outside the repo is used as is and raises no ignore-file concern",
  () =>
    withFixtureRepo((repoPath) =>
      withTempDirectory(async (catalogPath) => {
        writeFileSync(path.join(repoPath, ".gitignore"), "node_modules\n");
        writeFileSync(
          path.join(repoPath, "repo-dive.config.mjs"),
          `export default { catalog: { dir: ${JSON.stringify(catalogPath)} } };\n`,
        );

        const scan = await runCli(
          "scan",
          "--repo",
          repoPath,
          "--collectors",
          "commit-meta",
        );
        expect(scan.status, scan.stderr).toBe(0);
        expect(scan.stdout).toMatch(new RegExp(`Catalog: ${catalogPath}`));
        expect(scan.stderr).not.toMatch(/does not cover|do not cover/);
        expect(existsSync(path.join(catalogPath, "catalog.json"))).toBe(true);
        expect(existsSync(path.join(repoPath, ".repo-dive"))).toBe(false);

        const ignore = await runCli("ignore", "--repo", repoPath);
        expect(ignore.status, ignore.stderr).toBe(0);
        expect(ignore.stdout).toMatch(/outside/);
        expect(readFileSync(path.join(repoPath, ".gitignore"), "utf8")).toBe(
          "node_modules\n",
        );
      }),
    ),
);
