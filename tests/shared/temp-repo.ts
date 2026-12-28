import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const commitEnvironment = {
  GIT_AUTHOR_DATE: "2026-01-02T03:04:05Z",
  GIT_COMMITTER_DATE: "2026-01-02T03:04:05Z",
  GIT_AUTHOR_NAME: "Test Author",
  GIT_AUTHOR_EMAIL: "author@example.com",
  GIT_COMMITTER_NAME: "Test Author",
  GIT_COMMITTER_EMAIL: "author@example.com",
};

/**
 * Runs git with a fixed identity and date, which `environment` can override.
 * They come from the child's environment rather than `process.env`, which
 * concurrent tests share.
 */
export function runGitAs(
  cwd: string,
  environment: Record<string, string>,
  ...args: readonly string[]
): string {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...commitEnvironment, ...environment },
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed:\n${result.stderr}`);
  }
  return result.stdout;
}

export function runGit(cwd: string, ...args: readonly string[]): string {
  return runGitAs(cwd, {}, ...args);
}

/** Commits everything in the working tree. */
export function commitAll(
  repoPath: string,
  message: string,
  environment: Record<string, string> = {},
): void {
  runGit(repoPath, "add", ".");
  runGitAs(repoPath, environment, "commit", "-m", message);
}

/** Runs `use` in a new folder, which is removed however `use` ends. */
export async function withTempDirectory(
  use: (directoryPath: string) => Promise<void>,
): Promise<void> {
  const directoryPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-test-"));
  try {
    await use(directoryPath);
  } finally {
    rmSync(directoryPath, { force: true, recursive: true });
  }
}

/** Runs `use` in a temporary repository without commits, on branch `main`. */
export function withEmptyRepo(
  use: (repoPath: string) => Promise<void>,
): Promise<void> {
  return withTempDirectory(async (repoPath) => {
    runGit(repoPath, "init", "-b", "main");
    await use(repoPath);
  });
}

/**
 * Runs `use` in a temporary repository with two commits: the first adds
 * `hello.txt`, the second changes it and adds `readme.md`.
 */
export function withFixtureRepo(
  use: (repoPath: string) => Promise<void>,
): Promise<void> {
  return withEmptyRepo(async (repoPath) => {
    writeFileSync(path.join(repoPath, "hello.txt"), "hello\n");
    commitAll(repoPath, "Add hello");

    writeFileSync(path.join(repoPath, "hello.txt"), "hello world\n");
    writeFileSync(path.join(repoPath, "readme.md"), "# Fixture\n");
    commitAll(repoPath, "Update hello, add readme");

    await use(repoPath);
  });
}
