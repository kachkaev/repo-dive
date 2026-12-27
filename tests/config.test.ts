import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@effect/vitest";

import { arrayAt, numberAt, recordAt } from "../src/shared/json.ts";
import { rootDirectory, runCli } from "./shared/cli.ts";
import { readDashboardJson } from "./shared/read-dashboard-json.ts";
import {
  commitAll,
  withEmptyRepo,
  withFixtureRepo,
} from "./shared/temp-repo.ts";

// A config importing `repo-dive/config` from a repository without node_modules
// falls back to this package's own `exports`, which point at the built entry.
const configEntryBuilt = existsSync(
  path.join(rootDirectory, "dist", "config.js"),
);

const purposeCollectors = "languages,file-types,survival,file-survival";

test.concurrent(
  "file purposes split the files chart and bound what counts as lines",
  () =>
    withEmptyRepo(async (repoPath) => {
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
        const dashboard = readDashboardJson(repoPath);
        return {
          scanOutput: scan.stdout,
          lines: recordAt(arrayAt(dashboard, "survival").at(-1), "byPurpose"),
          files: recordAt(
            arrayAt(dashboard, "fileSurvival").at(-1),
            "byPurpose",
          ),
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

      write("src/app.ts", "export const app = 1;\n");
      write("src/app.test.ts", "test();\ntest();\n");
      write("src/__snapshots__/app.snap", "a\nb\nc\n");
      write("docs/guide.md", "# Guide\n");
      write("docs/logo.png", "not really\n");
      write(".claude/skills/a/SKILL.md", "# Skill\n");
      write("yarn.lock", "x\ny\n");
      write("package.json", "{}\n");
      commitAll(repoPath, "Add files");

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
    }),
);

test.concurrent(
  "a rule crossing the source line renews samples outside the current plan",
  () =>
    withFixtureRepo(async (repoPath) => {
      async function scan() {
        const result = await runCli(
          "scan",
          "--repo",
          repoPath,
          "--collectors",
          "survival",
        );
        expect(result.status, result.stderr).toBe(0);
        return result;
      }

      // One sample a month: the HEAD of this scan drops out of the plan as soon
      // as a newer commit lands in the same month.
      await scan();
      writeFileSync(path.join(repoPath, "more.ts"), "export {};\n");
      commitAll(repoPath, "Add more");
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
      expect(status.status, status.stderr).toBe(0);
      expect(status.stdout).not.toMatch(/to re-check/);

      // Rules spelled differently may pick other files, which takes a scan to
      // tell, so `status` says that rather than reporting nothing collected.
      writeFileSync(
        path.join(repoPath, "repo-dive.config.mjs"),
        'export default { filePurposes: { rules: [{ paths: ["hello.txt"], purpose: "docs" }] } };\n',
      );
      const edited = await runCli("status", "--repo", repoPath);
      expect(edited.status, edited.stderr).toBe(0);
      expect(edited.stdout).toMatch(
        /survival: (\d+)\/\1 commits collected.* to re-check/,
      );
      // They do pick the same files, so nothing needs collecting again.
      const confirmed = await scan();
      expect(confirmed.stdout).toMatch(/Collector runs: 0 new/);
    }),
);

/** Runs `use` in a one-commit repository carrying the given config source. */
function withConfigRepo(
  fileName: string,
  source: string,
  use: (repoPath: string) => Promise<void>,
) {
  return withEmptyRepo(async (repoPath) => {
    writeFileSync(path.join(repoPath, "a.txt"), "hello\n");
    writeFileSync(path.join(repoPath, fileName), source);
    commitAll(repoPath, "Init");
    await use(repoPath);
  });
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
    () =>
      withConfigRepo(
        "repo-dive.config.ts",
        defineConfigSource,
        async (repoPath) => {
          // The issue #194 shape: a bare clone in CI tracks a `.ts` config whose
          // `repo-dive/config` import only the running installation can satisfy.
          const result = await runCli("status", "--repo", repoPath);
          expect(result.status, result.stderr).toBe(0);
          expect(result.stdout).toMatch(/Commits: 1/);
        },
      ),
  );

test.concurrent(
  "status prefers the analyzed repository's own repo-dive over the fallback",
  () =>
    withConfigRepo(
      "repo-dive.config.ts",
      defineConfigSource,
      async (repoPath) => {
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
      },
    ),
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
      cases.map(({ specifier, missing }) =>
        withConfigRepo(
          "repo-dive.config.mjs",
          `import "${specifier}";\n\nexport default {};\n`,
          async (repoPath) => {
            const result = await runCli("status", "--repo", repoPath);
            expect(result.status).toBe(1);
            expect(result.stderr).toContain(
              `Failed to load repo-dive.config.mjs: Cannot find package '${missing}' imported from `,
            );
            expect(result.stderr).toContain(
              path.join(repoPath, "repo-dive.config.mjs"),
            );
          },
        ),
      ),
    );
  },
);
