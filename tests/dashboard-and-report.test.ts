import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";

import { expect, test } from "@effect/vitest";

import { rootDirectory, runCli, scanAndIndexOrThrow } from "./shared/cli.ts";
import { withFixtureRepo } from "./shared/temp-repo.ts";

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
    () =>
      withFixtureRepo(async (repoPath) => {
        // Just below the ranges that the per-dashboard cases use.
        const port = 18_000 + Math.floor(Math.random() * 2000);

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
      }),
  );

test
  .skipIf(!dashboardBuilt)
  .concurrent("report exports a self-contained HTML file", () =>
    withFixtureRepo(async (repoPath) => {
      await scanAndIndexOrThrow(repoPath, "commit-meta,churn");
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
    }),
  );

test.skipIf(!dashboardBuilt || !reactDashboardBuilt).concurrent.each(uiCases)(
  "report $label exports the $ui dashboard as one HTML file",
  ({ uiArgs, ui }) =>
    withFixtureRepo(async (repoPath) => {
      const dashboardDirectory = path.join(
        rootDirectory,
        "dist",
        dashboardDirNames[ui],
      );

      await scanAndIndexOrThrow(repoPath, "commit-meta,churn");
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
    }),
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
  ({ indexFirst, firstPort, uiArgs, ui }) =>
    withFixtureRepo(async (repoPath) => {
      const port = firstPort + Math.floor(Math.random() * 2000);

      if (indexFirst) {
        await scanAndIndexOrThrow(repoPath, "commit-meta,churn");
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
    }),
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
