import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "@effect/vitest";

import { arrayAt, numberAt, recordAt, stringAt } from "../src/shared/json.ts";

const rootDirectory = fileURLToPath(new URL("../", import.meta.url));

/**
 * The status code a raw GET of `target` gets. `fetch` normalizes the target,
 * so a malformed one has to be written by hand.
 */
function rawGetStatus(port: number, target: string) {
  return new Promise<number>((resolve, reject) => {
    const socket = net.connect(port, "localhost", () => {
      socket.write(
        `GET ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`,
      );
    });
    let received = "";
    socket.on("data", (chunk) => {
      received += chunk.toString();
    });
    socket.on("end", () => {
      resolve(Number(/^HTTP\/1\.1 (\d+)/.exec(received)?.[1]));
    });
    socket.on("error", reject);
  });
}

/** The build of each dashboard, as a folder of dist/. */
const dashboardDirNames = {
  effect: "dashboard",
  react: "dashboard-react",
} as const;

// Several tests exercise the full pipeline, which needs the built dashboard:
// the Effect UI one, unless `--ui react` asks for the React fallback.
const dashboardBuilt = existsSync(
  path.join(rootDirectory, "dist", dashboardDirNames.effect, "index.html"),
);
const reactDashboardBuilt = existsSync(
  path.join(rootDirectory, "dist", dashboardDirNames.react, "index.html"),
);

/** The `--ui` choices to test: left out, the default one, and the fallback. */
const uiCases = [
  { label: "without --ui", uiArgs: [], ui: "effect" },
  { label: "with --ui effect", uiArgs: ["--ui", "effect"], ui: "effect" },
  { label: "with --ui react", uiArgs: ["--ui", "react"], ui: "react" },
] as const;

// A config importing `repo-dive/config` from a repository without node_modules
// falls back to this package's own `exports`, which point at the built entry.
const configEntryBuilt = existsSync(
  path.join(rootDirectory, "dist", "config.js"),
);

/**
 * Starting the CLI costs a few hundred milliseconds before it does any work, so
 * the tests below run concurrently and wait on the child asynchronously — a
 * `spawnSync` here would block the event loop and serialize the whole file.
 */
async function runCli(...args: readonly string[]) {
  const child = spawn(process.execPath, ["src/cli.ts", ...args], {
    cwd: rootDirectory,
  });

  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk: Buffer) => {
    stdout += chunk.toString();
  });
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });

  const status = await new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });

  return { status, stdout, stderr };
}

const commitEnvironment = {
  GIT_AUTHOR_DATE: "2026-01-02T03:04:05Z",
  GIT_COMMITTER_DATE: "2026-01-02T03:04:05Z",
  GIT_AUTHOR_NAME: "Test Author",
  GIT_AUTHOR_EMAIL: "author@example.com",
  GIT_COMMITTER_NAME: "Test Author",
  GIT_COMMITTER_EMAIL: "author@example.com",
};

// The identity comes from the child's environment rather than `process.env`,
// which concurrent tests share.
function runGitAs(
  cwd: string,
  environment: Record<string, string>,
  ...args: readonly string[]
) {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...environment },
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed:\n${result.stderr}`);
  }
  return result.stdout;
}

function runGit(cwd: string, ...args: readonly string[]) {
  return runGitAs(cwd, commitEnvironment, ...args);
}

function createFixtureRepo(): string {
  const repoPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-test-"));
  runGit(repoPath, "init", "-b", "main");

  writeFileSync(path.join(repoPath, "hello.txt"), "hello\n");
  runGit(repoPath, "add", ".");
  runGit(repoPath, "commit", "-m", "Add hello");

  writeFileSync(path.join(repoPath, "hello.txt"), "hello world\n");
  writeFileSync(path.join(repoPath, "readme.md"), "# Fixture\n");
  runGit(repoPath, "add", ".");
  runGit(repoPath, "commit", "-m", "Update hello, add readme");

  return repoPath;
}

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
  async () => {
    const repoPath = createFixtureRepo();

    try {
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
    } finally {
      rmSync(repoPath, { force: true, recursive: true });
    }
  },
);

test.concurrent(
  "scan and index get past files an interrupted scan left half-written",
  async () => {
    const repoPath = createFixtureRepo();

    try {
      await runCli("scan", "--repo", repoPath, "--collectors", e2eCollectors);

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
    } finally {
      rmSync(repoPath, { force: true, recursive: true });
    }
  },
);

const purposeCollectors = "languages,file-types,survival,file-survival";

test.concurrent(
  "file purposes split the files chart and bound what counts as lines",
  async () => {
    const repoPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-test-"));
    function write(relativePath: string, content: string) {
      const filePath = path.join(repoPath, relativePath);
      mkdirSync(path.dirname(filePath), { recursive: true });
      writeFileSync(filePath, content);
    }
    /** Scans and indexes, returning the scan's summary and the newest samples. */
    async function scanAndIndex() {
      const scan = await runCli(
        "scan",
        "--repo",
        repoPath,
        "--collectors",
        purposeCollectors,
      );
      expect(scan.status, scan.stderr).toBe(0);
      const index = await runCli("index", "--repo", repoPath);
      expect(index.status, index.stderr).toBe(0);
      const dashboard: unknown = JSON.parse(
        readFileSync(
          path.join(repoPath, ".repo-dive", "index", "dashboard.json"),
          "utf8",
        ),
      );
      return {
        scanOutput: scan.stdout,
        lines: recordAt(arrayAt(dashboard, "survival").at(-1), "byPurpose"),
        files: recordAt(arrayAt(dashboard, "fileSurvival").at(-1), "byPurpose"),
        totalFiles: numberAt(
          arrayAt(dashboard, "fileTypes").at(-1),
          "totalFiles",
        ),
        byLanguage: recordAt(
          arrayAt(dashboard, "languages").at(-1),
          "byLanguage",
        ),
      };
    }

    try {
      runGit(repoPath, "init", "-b", "main");
      write("src/app.ts", "export const app = 1;\n");
      write("src/app.test.ts", "test();\ntest();\n");
      write("src/__snapshots__/app.snap", "a\nb\nc\n");
      write("docs/guide.md", "# Guide\n");
      write("docs/logo.png", "not really\n");
      write(".claude/skills/a/SKILL.md", "# Skill\n");
      write("yarn.lock", "x\ny\n");
      write("package.json", "{}\n");
      runGit(repoPath, "add", ".");
      runGit(repoPath, "commit", "-m", "Add files");

      const first = await scanAndIndex();
      expect(first.files).toStrictEqual({
        Production: 1,
        Tests: 1,
        "Test data": 1,
        Docs: 1,
        Assets: 1,
        "AI instructions": 1,
        "Generated & vendored": 1,
        Other: 1,
      });
      expect(first.totalFiles).toBe(8);
      // Every line belongs to a source purpose, and only those count.
      expect(first.lines).toStrictEqual({
        Production: 1,
        Tests: 2,
        Docs: 1,
        "AI instructions": 1,
      });
      expect(first.byLanguage).toStrictEqual({
        TypeScript: 3,
        Markdown: 2,
      });

      // A rule within the source side needs nothing collected again.
      write(
        "repo-dive.config.mjs",
        'export default { filePurposes: { rules: [{ paths: ["src/app.ts"], purpose: "tooling" }] } };\n',
      );
      const sameSide = await scanAndIndex();
      expect(sameSide.scanOutput).toMatch(/Collector runs: 0 new/);
      expect(sameSide.lines).toStrictEqual({
        Tooling: 1,
        Tests: 2,
        Docs: 1,
        "AI instructions": 1,
      });

      // A custom source purpose pulls a file across the boundary: its lines
      // start to count, which takes collecting them.
      write(
        "repo-dive.config.mjs",
        'export default { filePurposes: { rules: [{ paths: ["**/*.snap"], purpose: { type: "custom", name: "Snapshots", source: true } }] } };\n',
      );
      const crossing = await scanAndIndex();
      expect(crossing.scanOutput).toMatch(/Collector runs: 2 new/);
      expect(crossing.lines["Snapshots"]).toBe(3);
      expect(crossing.files["Snapshots"]).toBe(1);
      expect(crossing.files["Test data"]).toBeUndefined();

      // Starting from scratch leaves anything unmatched in Other, and so
      // uncounted — lines included.
      write(
        "repo-dive.config.mjs",
        'export default { filePurposes: { skipBuiltInRules: true, rules: [{ paths: ["src/**"], purpose: "production" }] } };\n',
      );
      const scratch = await scanAndIndex();
      expect(scratch.lines).toStrictEqual({ Production: 6 });
      expect(scratch.files["Other"]).toBe(5);
    } finally {
      rmSync(repoPath, { force: true, recursive: true });
    }
  },
);

test.concurrent(
  "a rule crossing the source line renews samples outside the current plan",
  async () => {
    const repoPath = createFixtureRepo();
    function scan() {
      return runCli("scan", "--repo", repoPath, "--collectors", "survival");
    }

    try {
      // One sample a month: the HEAD of this scan drops out of the plan as soon
      // as a newer commit lands in the same month.
      const first = await scan();
      expect(first.status, first.stderr).toBe(0);
      writeFileSync(path.join(repoPath, "more.ts"), "export {};\n");
      runGit(repoPath, "add", ".");
      runGit(repoPath, "commit", "-m", "Add more");
      const second = await scan();
      expect(second.stdout).toMatch(/Collector runs: 1 new/);

      // `hello.txt` is in the trees of both samples and starts to count.
      writeFileSync(
        path.join(repoPath, "repo-dive.config.mjs"),
        'export default { filePurposes: { rules: [{ paths: ["**/*.txt"], purpose: "docs" }] } };\n',
      );
      // The samples the first two scans took are renewed alongside the new HEAD.
      const crossing = await scan();
      expect(crossing.stdout).toMatch(/Collector runs: 3 new, 0 already/);

      const status = await runCli("status", "--repo", repoPath);
      expect(status.stdout).not.toMatch(/to re-check/);

      // Rules spelled differently may pick other files, which takes a scan to
      // tell, so `status` says that rather than reporting nothing collected.
      writeFileSync(
        path.join(repoPath, "repo-dive.config.mjs"),
        'export default { filePurposes: { rules: [{ paths: ["hello.txt"], purpose: "docs" }] } };\n',
      );
      const edited = await runCli("status", "--repo", repoPath);
      expect(edited.stdout).toMatch(
        /survival: (\d+)\/\1 commits collected.* to re-check/,
      );
      // They do pick the same files, so nothing needs collecting again.
      const confirmed = await scan();
      expect(confirmed.stdout).toMatch(/Collector runs: 0 new/);
    } finally {
      rmSync(repoPath, { force: true, recursive: true });
    }
  },
);

test.concurrent("status reports catalog coverage", async () => {
  const repoPath = createFixtureRepo();

  try {
    const beforeScan = await runCli("status", "--repo", repoPath);
    expect(beforeScan.status, beforeScan.stderr).toBe(0);
    expect(beforeScan.stdout).toMatch(/No catalog found/);

    await runCli("scan", "--repo", repoPath, "--collectors", "commit-meta");

    const afterScan = await runCli("status", "--repo", repoPath);
    expect(afterScan.status, afterScan.stderr).toBe(0);
    expect(afterScan.stdout).toMatch(/commit-meta: 2\/2 commits collected/);
    expect(afterScan.stdout).toMatch(/churn: 0\/2 commits collected/);
  } finally {
    rmSync(repoPath, { force: true, recursive: true });
  }
});

test.concurrent(
  "status counts snapshot collectors against the mainline only",
  async () => {
    const repoPath = createFixtureRepo();

    try {
      // A foreign history absorbed by an unrelated-histories merge: three commits
      // in the log, but only the two on the first-parent chain are ever scanned
      // for snapshots.
      runGit(repoPath, "checkout", "--orphan", "foreign");
      runGit(repoPath, "rm", "-rf", ".");
      writeFileSync(path.join(repoPath, "foreign.txt"), "foreign\n");
      runGit(repoPath, "add", ".");
      runGit(repoPath, "commit", "-m", "Add foreign");
      runGit(repoPath, "checkout", "main");
      runGit(
        repoPath,
        "merge",
        "--no-ff",
        "--allow-unrelated-histories",
        "foreign",
      );

      await runCli("scan", "--repo", repoPath, "--collectors", "file-types");

      const afterScan = await runCli("status", "--repo", repoPath);
      expect(afterScan.status, afterScan.stderr).toBe(0);
      expect(afterScan.stdout).toMatch(/Commits: 4/);
      // file-types is a tree collector, so its target is the mainline; commit-meta
      // reads the commit itself and stays counted against the whole log.
      expect(afterScan.stdout).toMatch(/file-types: 3\/3 commits collected/);
      expect(afterScan.stdout).toMatch(/commit-meta: 0\/4 commits collected/);
    } finally {
      rmSync(repoPath, { force: true, recursive: true });
    }
  },
);

test.concurrent("scan rejects unknown collectors", async () => {
  const repoPath = createFixtureRepo();

  try {
    const result = await runCli(
      "scan",
      "--repo",
      repoPath,
      "--collectors",
      "nope",
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Unknown collector: nope/);
  } finally {
    rmSync(repoPath, { force: true, recursive: true });
  }
});

/** A one-commit repository carrying the given `repo-dive.config.*` source. */
function createRepoWithConfig(fileName: string, source: string) {
  const repoPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-config-"));
  runGit(repoPath, "init", "-b", "main");
  writeFileSync(path.join(repoPath, "a.txt"), "hello\n");
  writeFileSync(path.join(repoPath, fileName), source);
  runGit(repoPath, "add", ".");
  runGit(repoPath, "commit", "-m", "Init");
  return repoPath;
}

const defineConfigSource = [
  'import { defineConfig } from "repo-dive/config";',
  "",
  "export default defineConfig({});",
  "",
].join("\n");

test
  .skipIf(!configEntryBuilt)
  .concurrent(
    "status loads a defineConfig config from a repository without node_modules",
    async () => {
      // The issue #194 shape: a bare clone in CI tracks a `.ts` config whose
      // `repo-dive/config` import only the running installation can satisfy.
      const repoPath = createRepoWithConfig(
        "repo-dive.config.ts",
        defineConfigSource,
      );
      try {
        const result = await runCli("status", "--repo", repoPath);
        expect(result.status, result.stderr).toBe(0);
        expect(result.stdout).toMatch(/Commits: 1/);
      } finally {
        rmSync(repoPath, { force: true, recursive: true });
      }
    },
  );

test.concurrent(
  "status prefers the analyzed repository's own repo-dive over the fallback",
  async () => {
    const repoPath = createRepoWithConfig(
      "repo-dive.config.ts",
      defineConfigSource,
    );
    try {
      // A local copy that announces itself the moment it is imported.
      const localCopyPath = path.join(repoPath, "node_modules", "repo-dive");
      mkdirSync(localCopyPath, { recursive: true });
      writeFileSync(
        path.join(localCopyPath, "package.json"),
        JSON.stringify({
          name: "repo-dive",
          type: "module",
          exports: { "./config": "./config.js" },
        }),
      );
      writeFileSync(
        path.join(localCopyPath, "config.js"),
        // Linking checks the named export before anything runs, so the copy
        // has to offer `defineConfig` for its top-level throw to be reached.
        'export const defineConfig = (config) => config;\nthrow new Error("the local copy was imported");\n',
      );
      const result = await runCli("status", "--repo", repoPath);
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(
        /Failed to load repo-dive\.config\.ts: the local copy was imported/,
      );
    } finally {
      rmSync(repoPath, { force: true, recursive: true });
    }
  },
);

test.concurrent(
  "status reports a config's unresolvable imports against the config file",
  async () => {
    // Only `repo-dive/*` falls back to the running installation, and when that
    // cannot help either, the error still names the file the user can fix.
    const cases = [
      {
        specifier: "repo-dive-not-a-real-package",
        missing: "repo-dive-not-a-real-package",
      },
      { specifier: "repo-dive/not-an-entry-point", missing: "repo-dive" },
    ];
    await Promise.all(
      cases.map(async ({ specifier, missing }) => {
        const repoPath = createRepoWithConfig(
          "repo-dive.config.mjs",
          `import "${specifier}";\n\nexport default {};\n`,
        );
        try {
          const result = await runCli("status", "--repo", repoPath);
          expect(result.status).toBe(1);
          expect(result.stderr).toContain(
            `Failed to load repo-dive.config.mjs: Cannot find package '${missing}' imported from `,
          );
          expect(result.stderr).toContain(
            path.join(repoPath, "repo-dive.config.mjs"),
          );
        } finally {
          rmSync(repoPath, { force: true, recursive: true });
        }
      }),
    );
  },
);

test.concurrent("scan fails gracefully outside a git repository", async () => {
  const nonRepoPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-no-"));

  try {
    const result = await runCli("scan", "--repo", nonRepoPath);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Not a git repository/);
  } finally {
    rmSync(nonRepoPath, { force: true, recursive: true });
  }
});

/**
 * Starts a CLI invocation that ends up serving a dashboard and resolves once
 * it says where, with everything it printed so far. The caller kills the
 * child; a child that never gets there is killed here.
 */
async function spawnServing(args: readonly string[]) {
  const server = spawn(process.execPath, ["src/cli.ts", ...args], {
    cwd: rootDirectory,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out. Output so far:\n${output}`));
      }, 30_000);
      server.stdout.on("data", (chunk: Buffer) => {
        output += chunk.toString();
        if (output.includes("Serving on")) {
          clearTimeout(timer);
          resolve();
        }
      });
      server.stderr.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });
      server.on("exit", () => {
        clearTimeout(timer);
        reject(new Error(`Exited before serving. Output:\n${output}`));
      });
    });
  } catch (error) {
    server.kill();
    throw error;
  }
  return { server, output };
}

test
  .skipIf(!dashboardBuilt)
  .concurrent(
    "bare invocation runs the whole pipeline and serves the dashboard",
    async () => {
      const repoPath = createFixtureRepo();
      const port = 4900 + Math.floor(Math.random() * 90);

      try {
        const { server, output } = await spawnServing([
          "--repo",
          repoPath,
          "--port",
          String(port),
          "--no-open",
        ]);
        try {
          expect(output).toMatch(/Step 1\/3/);
          expect(output).toMatch(/Step 2\/3/);
          expect(output).toMatch(/Indexed 2 commits/);

          const response = await fetch(
            `http://localhost:${port}/dashboard.json`,
          );
          expect(response.ok).toBe(true);
          expect(response.headers.get("cache-control")).toBe("no-store");
          const body = await response.text();
          expect(body).toMatch(/"commitCount":2/);
        } finally {
          server.kill();
        }
      } finally {
        rmSync(repoPath, { force: true, recursive: true });
      }
    },
  );

test
  .skipIf(!dashboardBuilt)
  .concurrent("report exports a self-contained HTML file", async () => {
    const repoPath = createFixtureRepo();

    try {
      await runCli(
        "scan",
        "--repo",
        repoPath,
        "--collectors",
        "commit-meta,churn",
      );
      await runCli("index", "--repo", repoPath);
      const result = await runCli("report", "--repo", repoPath);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toMatch(/self-contained/);

      const reportHtml = readFileSync(
        path.join(repoPath, ".repo-dive", "index", "report.html"),
        "utf8",
      );
      expect(reportHtml).toMatch(/window\.__REPO_DIVE_DATA__ = \{/);
      expect(reportHtml).toMatch(/"commitCount":2/);
      expect(reportHtml).not.toMatch(/src="\/assets/);
      expect(reportHtml).not.toMatch(/<link rel="stylesheet"/);
    } finally {
      rmSync(repoPath, { force: true, recursive: true });
    }
  });

test.skipIf(!dashboardBuilt || !reactDashboardBuilt).concurrent.each(uiCases)(
  "report $label exports the $ui dashboard as one HTML file",
  async ({ uiArgs, ui }) => {
    const repoPath = createFixtureRepo();
    const dashboardDirectory = path.join(
      rootDirectory,
      "dist",
      dashboardDirNames[ui],
    );

    try {
      await runCli(
        "scan",
        "--repo",
        repoPath,
        "--collectors",
        "commit-meta,churn",
      );
      await runCli("index", "--repo", repoPath);
      const outPath = path.join(repoPath, "report-with-ui.html");
      const result = await runCli(
        "report",
        "--repo",
        repoPath,
        ...uiArgs,
        "--out",
        outPath,
      );
      expect(result.status, result.stderr).toBe(0);

      const reportHtml = readFileSync(outPath, "utf8");
      const script = /src="\.\/(assets\/[^"]+\.js)"/.exec(
        readFileSync(path.join(dashboardDirectory, "index.html"), "utf8"),
      )?.[1];
      expect(script).toBeDefined();
      // The inlined bundle is this dashboard's, not the other one's.
      expect(reportHtml).toContain(
        readFileSync(path.join(dashboardDirectory, script ?? ""), "utf8").slice(
          0,
          200,
        ),
      );
      expect(reportHtml).toMatch(/window\.__REPO_DIVE_DATA__ = \{/);
      expect(reportHtml).not.toMatch(/src="\.?\/assets/);
      expect(reportHtml).not.toMatch(/<link rel="stylesheet"/);
    } finally {
      rmSync(repoPath, { force: true, recursive: true });
    }
  },
);

test.skipIf(!dashboardBuilt || !reactDashboardBuilt).concurrent.each(
  [
    { command: "dashboard", indexFirst: true },
    { command: "the bare pipeline", indexFirst: false },
  ].flatMap((commandCase, commandIndex) =>
    uiCases.map((uiCase, uiIndex) => ({
      ...commandCase,
      ...uiCase,
      // Ranges of their own, wide enough that concurrent runs rarely meet.
      firstPort: 20_000 + (commandIndex * uiCases.length + uiIndex) * 2000,
    })),
  ),
)(
  "$command $label serves the $ui dashboard",
  async ({ indexFirst, firstPort, uiArgs, ui }) => {
    const repoPath = createFixtureRepo();
    const port = firstPort + Math.floor(Math.random() * 2000);

    try {
      if (indexFirst) {
        await runCli(
          "scan",
          "--repo",
          repoPath,
          "--collectors",
          "commit-meta,churn",
        );
        await runCli("index", "--repo", repoPath);
      }

      const { server } = await spawnServing([
        ...(indexFirst ? ["dashboard"] : []),
        "--repo",
        repoPath,
        "--port",
        String(port),
        "--no-open",
        ...uiArgs,
      ]);
      try {
        const indexHtml = readFileSync(
          path.join(rootDirectory, "dist", dashboardDirNames[ui], "index.html"),
          "utf8",
        );
        const response = await fetch(`http://localhost:${port}/`);
        expect(response.ok).toBe(true);
        expect(await response.text()).toBe(indexHtml);

        // Neither dashboard routes on the client, so an unknown path or a
        // missing asset is not found, and nothing outside the build is served.
        const pageResponse = await fetch(`http://localhost:${port}/missing`, {
          headers: { accept: "text/html" },
        });
        expect(pageResponse.status).toBe(404);
        const assetResponse = await fetch(
          `http://localhost:${port}/assets/missing.js`,
        );
        expect(assetResponse.status).toBe(404);
        expect(await rawGetStatus(port, "/%2e%2e/%2e%2e/package.json")).toBe(
          404,
        );

        // A folder and a request URL such as `//` used to crash the server.
        // A folder redirects to its trailing-slash form, which is not found
        // without an index.html of its own, and `//` is the root.
        const redirectResponse = await fetch(
          `http://localhost:${port}/assets`,
          {
            redirect: "manual",
          },
        );
        expect(redirectResponse.status).toBe(301);
        expect(redirectResponse.headers.get("location")).toBe("/assets/");
        const folderResponse = await fetch(`http://localhost:${port}/assets`);
        expect(folderResponse.status).toBe(404);
        expect(await rawGetStatus(port, "//")).toBe(200);
        const responseAfterwards = await fetch(`http://localhost:${port}/`);
        expect(responseAfterwards.ok).toBe(true);
      } finally {
        server.kill();
      }
    } finally {
      rmSync(repoPath, { force: true, recursive: true });
    }
  },
);

const bundledCliPath = path.join(rootDirectory, "dist", "cli.js");

test.skipIf(!existsSync(bundledCliPath))(
  "the bundled CLI embeds none of the build output",
  () => {
    // `new URL(`…${name}`, import.meta.url)` makes Vite glob the folder and
    // inline every match as a data: URL — the previous dist/cli.js included,
    // so the bundle would grow with every build.
    expect(readFileSync(bundledCliPath, "utf8")).not.toMatch(
      /data:[\w+./-]+;base64,/,
    );
  },
);

test.concurrent("--ui rejects an unknown dashboard", async () => {
  const result = await runCli("report", "--ui", "vue");
  expect(result.status).not.toBe(0);
  expect(result.stderr).toMatch(/react/);
  expect(result.stderr).toMatch(/effect/);
});

test.concurrent(
  "index splits lint disables by linter and merges their rules",
  async () => {
    const repoPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-lint-"));
    runGit(repoPath, "init", "-b", "main");
    try {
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
      runGit(repoPath, "add", ".");
      runGit(repoPath, "commit", "-m", "Init");

      await runCli(
        "scan",
        "--repo",
        repoPath,
        "--collectors",
        "commit-meta,directives",
      );
      const indexRun = await runCli("index", "--repo", repoPath);
      expect(indexRun.status, indexRun.stderr).toBe(0);

      const dashboard: unknown = JSON.parse(
        readFileSync(
          path.join(repoPath, ".repo-dive", "index", "dashboard.json"),
          "utf8",
        ),
      );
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
    } finally {
      rmSync(repoPath, { force: true, recursive: true });
    }
  },
);

test.concurrent(
  "index merges contributor aliases from repo-dive.config.ts",
  async () => {
    const repoPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-alias-"));
    runGit(repoPath, "init", "-b", "main");

    function commitAs(
      email: string,
      name: string,
      subject: string,
      coAuthors: string[] = [],
    ) {
      const identity = {
        ...commitEnvironment,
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
      runGitAs(repoPath, identity, "add", ".");
      const message = [
        subject,
        ...(coAuthors.length > 0
          ? ["", ...coAuthors.map((entry) => `Co-authored-by: ${entry}`)]
          : []),
      ].join("\n");
      runGitAs(repoPath, identity, "commit", "-m", message);
    }

    try {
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

      await runCli(
        "scan",
        "--repo",
        repoPath,
        "--collectors",
        "commit-meta,churn,survival",
      );
      const indexRun = await runCli("index", "--repo", repoPath);
      expect(indexRun.status, indexRun.stderr).toBe(0);

      const dashboard: unknown = JSON.parse(
        readFileSync(
          path.join(repoPath, ".repo-dive", "index", "dashboard.json"),
          "utf8",
        ),
      );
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
    } finally {
      rmSync(repoPath, { force: true, recursive: true });
    }
  },
);

test.concurrent(
  "index reads survival and co-authors through the current .mailmap",
  async () => {
    const repoPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-mailmap-"));
    runGit(repoPath, "init", "-b", "main");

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
      runGitAs(repoPath, identity, "add", ".");
      runGitAs(repoPath, identity, "commit", "-m", message);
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

    try {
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

      const dashboard: unknown = JSON.parse(
        readFileSync(
          path.join(repoPath, ".repo-dive", "index", "dashboard.json"),
          "utf8",
        ),
      );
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
    } finally {
      rmSync(repoPath, { force: true, recursive: true });
    }
  },
);

test.concurrent(
  "index sums founding-graft lineages into the tree timelines",
  async () => {
    const repoPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-lineage-"));

    function commitAt(isoDate: string, name: string) {
      const environment = {
        ...commitEnvironment,
        GIT_AUTHOR_DATE: isoDate,
        GIT_COMMITTER_DATE: isoDate,
      };
      writeFileSync(path.join(repoPath, name), `${name}\n`);
      runGitAs(repoPath, environment, "add", ".");
      runGitAs(repoPath, environment, "commit", "-m", name);
    }
    function mergeAt(isoDate: string, branch: string) {
      runGitAs(
        repoPath,
        {
          ...commitEnvironment,
          GIT_AUTHOR_DATE: isoDate,
          GIT_COMMITTER_DATE: isoDate,
        },
        "merge",
        "--no-ff",
        "--allow-unrelated-histories",
        branch,
      );
    }

    try {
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

      const dashboard: unknown = JSON.parse(
        readFileSync(
          path.join(repoPath, ".repo-dive", "index", "dashboard.json"),
          "utf8",
        ),
      );
      const totals = arrayAt(dashboard, "fileTypes").map((row) =>
        numberAt(row, "totalFiles"),
      );
      // 1 then 2 files in the old repo; the plugin snapshot adds its file to
      // the carried-forward old repo (3); the assembly commits are skipped,
      // and the first post-assembly snapshot holds everything by itself
      // (workspace + old-a + old-b + plugin-a + post-assembly = 5) — no
      // crash-to-zero and no double counting at the boundary.
      expect(totals).toStrictEqual([1, 2, 3, 5]);
    } finally {
      rmSync(repoPath, { force: true, recursive: true });
    }
  },
);

test.concurrent("query runs read-only SQL against the cube", async () => {
  const repoPath = createFixtureRepo();

  try {
    await runCli(
      "scan",
      "--repo",
      repoPath,
      "--collectors",
      "commit-meta,churn",
    );
    await runCli("index", "--repo", repoPath);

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
  } finally {
    rmSync(repoPath, { force: true, recursive: true });
  }
});

test.concurrent("mcp serves the cube over stdio", async () => {
  const repoPath = createFixtureRepo();

  try {
    await runCli("scan", "--repo", repoPath, "--collectors", "commit-meta");
    await runCli("index", "--repo", repoPath);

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
  } finally {
    rmSync(repoPath, { force: true, recursive: true });
  }
});

test.concurrent(
  "scan warns about ignore files that do not cover the catalog, and ignore fixes them",
  async () => {
    const repoPath = createFixtureRepo();

    try {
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
    } finally {
      rmSync(repoPath, { force: true, recursive: true });
    }
  },
);

test.concurrent(
  "a catalog configured outside the repo is used as is and raises no ignore-file concern",
  async () => {
    const repoPath = createFixtureRepo();
    const catalogPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-out-"));

    try {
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
    } finally {
      rmSync(repoPath, { force: true, recursive: true });
      rmSync(catalogPath, { force: true, recursive: true });
    }
  },
);
