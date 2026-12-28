import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@effect/vitest";

import { arrayAt, numberAt, recordAt, stringAt } from "../src/shared/json.ts";
import {
  rootDirectory,
  runCli,
  runCliOrThrow,
  scanAndIndexOrThrow,
} from "./shared/cli.ts";
import { readDashboardJson } from "./shared/read-dashboard-json.ts";
import {
  commitAll,
  runGit,
  runGitAs,
  withEmptyRepo,
  withFixtureRepo,
  withTempDirectory,
} from "./shared/temp-repo.ts";

test.concurrent(
  "index splits lint disables by linter and merges their rules",
  () =>
    withEmptyRepo(async (repoPath) => {
      writeFileSync(
        path.join(repoPath, "index.ts"),
        [
          "// eslint-disable-next-line no-console",
          "console.log(1);",
          "// oxlint-disable-next-line no-console",
          "console.log(2);",
          "/* oxlint-disable typescript/no-explicit-any */",
          "let a: any;",
          "let b: any;",
          "/* oxlint-enable typescript/no-explicit-any */",
          "",
        ].join("\n"),
      );
      commitAll(repoPath, "Init");

      await runCliOrThrow(
        "scan",
        "--repo",
        repoPath,
        "--collectors",
        "commit-meta,directives",
      );
      const indexRun = await runCli("index", "--repo", repoPath);
      expect(indexRun.status, indexRun.stderr).toBe(0);

      const dashboard = readDashboardJson(repoPath);
      expect(arrayAt(dashboard, "directives").at(-1)).toMatchObject({
        eslintNextLine: 1,
        eslintLine: 0,
        eslintBlocks: 0,
        oxlintNextLine: 1,
        oxlintLine: 0,
        oxlintBlocks: 1,
        blockCoveredLines: 2,
      });
      expect(arrayAt(dashboard, "topRules")).toStrictEqual([
        { rule: "no-console", count: 2, byLinter: { eslint: 1, oxlint: 1 } },
        {
          rule: "typescript/no-explicit-any",
          count: 1,
          byLinter: { oxlint: 1 },
        },
      ]);
    }),
);

test.concurrent(
  "index merges contributor aliases from repo-dive.config.ts",
  () =>
    withEmptyRepo(async (repoPath) => {
      function commitAs(
        email: string,
        name: string,
        subject: string,
        coAuthors: string[] = [],
      ) {
        const identity = {
          GIT_AUTHOR_EMAIL: email,
          GIT_AUTHOR_NAME: name,
          GIT_COMMITTER_EMAIL: email,
          GIT_COMMITTER_NAME: name,
        };
        // One file per commit, so every author keeps a living line for the
        // survival bands to name. `.md` rather than `.txt`: only source files are
        // blamed for survival.
        writeFileSync(
          path.join(repoPath, `${subject.replaceAll(" ", "-")}.md`),
          `${subject}\n`,
        );
        const message = [
          subject,
          ...(coAuthors.length > 0
            ? ["", ...coAuthors.map((entry) => `Co-authored-by: ${entry}`)]
            : []),
        ].join("\n");
        commitAll(repoPath, message, identity);
      }

      commitAs("alice@work.example", "Alice", "first");
      // Co-authored across kinds, and by an alias of the author herself — the
      // agent's help counts, Alice crediting Alice does not.
      commitAs("alice@personal.example", "Alice", "second", [
        "Claude <noreply@anthropic.com>",
        "Alice <alice@work.example>",
      ]);
      // A bot identity — its kind should be auto-derived without config.
      commitAs(
        "29139614+renovate[bot]@users.noreply.github.com",
        "renovate[bot]",
        "bump deps",
      );
      // An AI agent recognizable only by its name: the email says nothing.
      commitAs("noreply@anthropic.com", "Claude", "agent edit");

      // A .ts config (exercises Node's type stripping through the real CLI).
      // A plain object rather than `defineConfig`, so that this test does not
      // depend on the built `dist/config.js` the import would fall back to.
      writeFileSync(
        path.join(repoPath, "repo-dive.config.ts"),
        [
          "const config = {",
          "  contributors: {",
          "    aliases: [",
          "      {",
          '        emails: ["alice@work.example", "alice@personal.example"],',
          '        displayName: "Alice A.",',
          '        url: "https://github.com/alice",',
          "      },",
          "    ],",
          "  },",
          "};",
          "export default config;",
          "",
        ].join("\n"),
      );

      await runCliOrThrow(
        "scan",
        "--repo",
        repoPath,
        "--collectors",
        "commit-meta,churn,survival",
      );
      const indexRun = await runCli("index", "--repo", repoPath);
      expect(indexRun.status, indexRun.stderr).toBe(0);

      const dashboard = readDashboardJson(repoPath);
      const contributorCount = numberAt(
        recordAt(dashboard, "repo"),
        "contributorCount",
      );
      expect(
        contributorCount,
        "Alice's aliases collapse; the bot and the AI agent stay separate",
      ).toBe(3);

      // A fixture repo has no origin, so the report has nothing to link to and
      // falls back to naming the checkout. The bounding shas are what its
      // header hangs the "coverage" dates off.
      const repo = recordAt(dashboard, "repo");
      expect(repo).not.toHaveProperty("remoteUrl");
      expect(stringAt(repo, "name")).toBe(path.basename(repoPath));
      expect(stringAt(repo, "firstCommitSha")).toMatch(/^[\da-f]{10}$/);
      expect(stringAt(repo, "lastCommitSha")).toMatch(/^[\da-f]{10}$/);

      const contributors = arrayAt(dashboard, "contributors");
      expect(
        contributors,
        "every contributor is listed, not just the top ones",
      ).toHaveLength(contributorCount);
      const aliceIndex = contributors.findIndex(
        (row) => stringAt(row, "email") === "alice@work.example",
      );
      expect(aliceIndex, "Alice should be present").not.toBe(-1);
      const alice = contributors[aliceIndex];
      expect(stringAt(alice, "name")).toBe("Alice A.");
      expect(stringAt(alice, "url")).toBe("https://github.com/alice");
      expect(stringAt(alice, "kind")).toBe("human");
      expect(
        alice,
        "the dashboard tallies contributors over the range it shows",
      ).not.toHaveProperty("commits");

      const botIndex = contributors.findIndex(
        (row) => stringAt(row, "kind") === "bot",
      );
      expect(botIndex, "renovate should be auto-classified as a bot").not.toBe(
        -1,
      );
      expect(stringAt(contributors[botIndex], "email")).toBe("renovate[bot]");
      const agentIndex = contributors.findIndex(
        (row) => stringAt(row, "kind") === "ai",
      );
      expect(agentIndex, "Claude should be classified as an AI agent").not.toBe(
        -1,
      );

      // Commit rows point at their author and their cross-kind co-authors, so
      // the dashboard can tally either end of the same edge over any range.
      const commitRows = arrayAt(dashboard, "commits");
      for (const row of commitRows) {
        expect(row).toHaveProperty("contributor");
      }
      const aliceCommits = commitRows.filter(
        (row) => numberAt(row, "contributor") === aliceIndex,
      );
      expect(aliceCommits, "Alice's aliases collapse").toHaveLength(2);
      expect(
        aliceCommits.map((row) => arrayAt(row, "helpers")),
        "one of Alice's commits was co-authored by an AI agent",
      ).toContainEqual([agentIndex]);
      expect(
        commitRows.flatMap((row) => arrayAt(row, "helpers")),
        "that is the only cross-kind help: Alice crediting an alias of herself is human-to-human, and the bot neither gave nor received any",
      ).toEqual([agentIndex]);

      // Each commit row carries its author's kind, so the dashboard can split
      // the calendar and monthly charts without re-deriving kinds client-side.
      const commitKinds = arrayAt(dashboard, "commits").map((row) =>
        stringAt(row, "kind"),
      );
      // Same-second fixture commits have no stable order; compare as a multiset.
      expect(commitKinds.toSorted()).toEqual(["ai", "bot", "human", "human"]);

      // Survival facts carry only an email, so a band's label has to be
      // recovered from the commits: the kind, because without the author's name
      // "Claude <noreply@anthropic.com>" reads as an ordinary human, and the
      // name a human's band goes by, which is never their address.
      const survivalAuthors = Object.keys(
        recordAt(arrayAt(dashboard, "survival").at(-1), "byContributor"),
      );
      expect(
        survivalAuthors.toSorted(),
        "bands go by name, not by email",
      ).toEqual(["AI agents", "Alice A.", "Bots"]);
    }),
);

test.concurrent(
  "index reads survival and co-authors through the current .mailmap",
  () =>
    withEmptyRepo(async (repoPath) => {
      function commitAs(
        name: string,
        email: string,
        isoDate: string,
        file: string,
        message: string,
        content = "export const value = 1;\n",
      ) {
        const identity = {
          GIT_AUTHOR_NAME: name,
          GIT_AUTHOR_EMAIL: email,
          GIT_COMMITTER_NAME: name,
          GIT_COMMITTER_EMAIL: email,
          GIT_AUTHOR_DATE: isoDate,
          GIT_COMMITTER_DATE: isoDate,
        };
        writeFileSync(path.join(repoPath, file), content);
        commitAll(repoPath, message, identity);
      }

      async function scan() {
        const scanRun = await runCli(
          "scan",
          "--repo",
          repoPath,
          "--collectors",
          "commit-meta,survival,file-survival",
        );
        expect(scanRun.status, scanRun.stderr).toBe(0);
      }

      commitAs(
        "alice",
        "alice@personal.example",
        "2026-01-10T12:00:00Z",
        "personal.ts",
        "Add personal.ts",
      );
      commitAs(
        "Alice Example",
        "alice@work.example",
        "2026-02-10T12:00:00Z",
        "work.ts",
        "Add work.ts",
      );
      // Snapshots collected before the .mailmap existed keep the raw email.
      await scan();

      commitAs(
        "renovate[bot]",
        "29139614+renovate[bot]@users.noreply.github.com",
        "2026-03-10T12:00:00Z",
        "bot.ts",
        "Add bot.ts\n\nCo-authored-by: alice <alice@personal.example>",
      );
      commitAs(
        "Alice Example",
        "alice@work.example",
        "2026-04-10T12:00:00Z",
        ".mailmap",
        "Add .mailmap",
        "Alice Example <alice@work.example> <alice@personal.example>\n",
      );
      await scan();
      const indexRun = await runCli("index", "--repo", repoPath);
      expect(indexRun.status, indexRun.stderr).toBe(0);

      const dashboard = readDashboardJson(repoPath);
      expect(
        arrayAt(dashboard, "contributors").map((row) => [
          stringAt(row, "name"),
          stringAt(row, "email"),
        ]),
        "the human co-author on the bot's commit is no contributor of her own",
      ).toStrictEqual([
        ["Alice Example", "alice@work.example"],
        ["Renovate", "renovate[bot]"],
      ]);
      const botCommit = arrayAt(dashboard, "commits").find(
        (row) => stringAt(row, "kind") === "bot",
      );
      expect(
        arrayAt(botCommit, "helpers"),
        "the bot's commit credits the one Alice",
      ).toStrictEqual([0]);

      for (const key of ["survival", "fileSurvival"]) {
        const labels = new Set(
          arrayAt(dashboard, key).flatMap((row) =>
            Object.keys(recordAt(row, "byContributor")),
          ),
        );
        expect(
          [...labels].toSorted(),
          `${key} names Alice one way, snapshots from before the .mailmap included`,
        ).toStrictEqual(["Alice Example", "Bots"]);
      }
    }),
);

test.concurrent(
  "index sums founding-graft lineages into the tree timelines",
  () =>
    withTempDirectory(async (repoPath) => {
      function commitAt(isoDate: string, name: string) {
        const environment = {
          GIT_AUTHOR_DATE: isoDate,
          GIT_COMMITTER_DATE: isoDate,
        };
        writeFileSync(path.join(repoPath, name), `${name}\n`);
        commitAll(repoPath, name, environment);
      }
      function mergeAt(isoDate: string, branch: string) {
        runGitAs(
          repoPath,
          {
            GIT_AUTHOR_DATE: isoDate,
            GIT_COMMITTER_DATE: isoDate,
          },
          "merge",
          "--no-ff",
          "--allow-unrelated-histories",
          branch,
        );
      }

      // Two pre-migration repositories evolving in parallel…
      runGit(repoPath, "init", "-b", "old");
      commitAt("2020-01-01T00:00:00Z", "old-a.txt");
      commitAt("2020-06-01T00:00:00Z", "old-b.txt");
      runGit(repoPath, "checkout", "--orphan", "plugin");
      runGit(repoPath, "rm", "-rf", ".");
      commitAt("2022-01-01T00:00:00Z", "plugin-a.txt");
      // …assembled effect-style: a fresh skeleton root immediately followed
      // by merges of the absorbed histories, then ordinary development.
      runGit(repoPath, "checkout", "--orphan", "main");
      runGit(repoPath, "rm", "-rf", ".");
      commitAt("2024-01-01T00:00:00Z", "workspace.txt");
      mergeAt("2024-01-01T00:01:00Z", "old");
      mergeAt("2024-01-01T00:02:00Z", "plugin");
      commitAt("2024-02-01T00:00:00Z", "post-assembly.txt");

      const scanRun = await runCli(
        "scan",
        "--repo",
        repoPath,
        "--collectors",
        "file-types",
      );
      expect(scanRun.status, scanRun.stderr).toBe(0);
      const indexRun = await runCli("index", "--repo", repoPath);
      expect(indexRun.status, indexRun.stderr).toBe(0);

      const dashboard = readDashboardJson(repoPath);
      const totals = arrayAt(dashboard, "fileTypes").map((row) =>
        numberAt(row, "totalFiles"),
      );
      // 1 then 2 files in the old repo; the plugin snapshot adds its file to
      // the carried-forward old repo (3); the assembly commits are skipped,
      // and the first post-assembly snapshot holds everything by itself
      // (workspace + old-a + old-b + plugin-a + post-assembly = 5) — no
      // crash-to-zero and no double counting at the boundary.
      expect(totals).toStrictEqual([1, 2, 3, 5]);
    }),
);

test.concurrent("query runs read-only SQL against the cube", () =>
  withFixtureRepo(async (repoPath) => {
    await scanAndIndexOrThrow(repoPath, "commit-meta,churn");

    const result = await runCli(
      "query",
      "--repo",
      repoPath,
      "--json",
      "SELECT count(*) AS n FROM commits",
    );
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/"n": 2/);

    const rejected = await runCli(
      "query",
      "--repo",
      repoPath,
      "DELETE FROM facts",
    );
    expect(rejected.status).toBe(1);
    expect(rejected.stderr).toMatch(/Only read-only queries/);
  }),
);

test.concurrent("mcp serves the cube over stdio", () =>
  withFixtureRepo(async (repoPath) => {
    await scanAndIndexOrThrow(repoPath, "commit-meta");

    const server = spawn(
      process.execPath,
      ["src/cli.ts", "mcp", "--repo", repoPath],
      { cwd: rootDirectory, stdio: ["pipe", "pipe", "ignore"] },
    );

    try {
      let output = "";
      const done = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`Timed out. Output so far:\n${output}`));
        }, 20_000);
        server.stdout.on("data", (chunk: Buffer) => {
          output += chunk.toString();
          if (output.includes('"structuredContent"')) {
            clearTimeout(timer);
            resolve();
          }
        });
        server.on("exit", () => {
          clearTimeout(timer);
          reject(new Error(`Server exited early. Output:\n${output}`));
        });
      });

      server.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } })}\n`,
      );
      server.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`,
      );
      server.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "query", arguments: { sql: "SELECT count(*) AS n FROM commits" } } })}\n`,
      );
      await done;

      expect(output).toMatch(/"serverInfo":\{"name":"repo-dive"/);
      expect(output).toMatch(/"rows":\[\{"n":2\}\]/);
    } finally {
      server.kill();
    }
  }),
);
