import path from "node:path";

import { Effect, FileSystem, type PlatformError, type Scope } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { type CommandError, runGit } from "../git.ts";

/**
 * Materializes a commit into a detached temporary worktree, runs `use` and
 * always cleans up. The user's own working tree is never touched: the checkout
 * lives under the OS temp directory and is removed via `git worktree remove`.
 */
export const withTemporaryWorktree = Effect.fn("withTemporaryWorktree")(
  function* <A, E, R>(
    repoRoot: string,
    sha: string,
    use: (worktreePath: string) => Effect.Effect<A, E, R>,
  ): Effect.fn.Return<
    A,
    E | CommandError | PlatformError.PlatformError,
    | R
    | ChildProcessSpawner.ChildProcessSpawner
    | FileSystem.FileSystem
    | Scope.Scope
  > {
    const fs = yield* FileSystem.FileSystem;
    // Not makeTempDirectoryScoped: its cleanup turns a failed removal into a
    // defect, and a leftover temporary directory is not worth failing a scan.
    const parentDir = yield* Effect.acquireRelease(
      fs.makeTempDirectory({ prefix: "repo-dive-wt-" }),
      (dir) =>
        fs.remove(dir, { force: true, recursive: true }).pipe(Effect.ignore),
    );
    const worktreePath = path.join(parentDir, sha.slice(0, 12));

    // core.hooksPath=/dev/null keeps the analyzed repo's own hooks (husky,
    // mise, install-on-checkout, …) from running — the checkout must be inert.
    yield* Effect.acquireRelease(
      runGit([
        "-c",
        "core.hooksPath=/dev/null",
        "-C",
        repoRoot,
        "worktree",
        "add",
        "--detach",
        "--force",
        worktreePath,
        sha,
      ]),
      () =>
        runGit([
          "-C",
          repoRoot,
          "worktree",
          "remove",
          "--force",
          worktreePath,
        ]).pipe(Effect.ignore),
    );

    return yield* use(worktreePath);
  },
  Effect.scoped,
);
