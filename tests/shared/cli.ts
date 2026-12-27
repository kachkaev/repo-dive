import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const rootDirectory = fileURLToPath(new URL("../../", import.meta.url));

type CliResult = {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
};

/**
 * Starting the CLI costs a few hundred milliseconds before it does any work, so
 * the tests run concurrently and wait on the child asynchronously — a
 * `spawnSync` here would block the event loop and serialize the whole file.
 *
 * Resolves whatever the exit status, for the test to assert on. Runs that only
 * prepare a test's ground go through `runCliOrThrow`.
 */
export async function runCli(...args: readonly string[]): Promise<CliResult> {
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

/** `runCli` for the runs a test takes for granted: throws unless they succeed. */
export async function runCliOrThrow(
  ...args: readonly string[]
): Promise<CliResult> {
  const result = await runCli(...args);
  if (result.status !== 0) {
    throw new Error(
      `repo-dive ${args.join(" ")} exited with ${result.status}:\n${result.stderr}`,
    );
  }
  return result;
}

/** Prepares a repository for the commands that read the index. */
export async function scanAndIndexOrThrow(
  repoPath: string,
  collectors: string,
): Promise<void> {
  await runCliOrThrow("scan", "--repo", repoPath, "--collectors", collectors);
  await runCliOrThrow("index", "--repo", repoPath);
}
