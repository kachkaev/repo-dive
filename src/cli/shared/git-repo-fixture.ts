import { spawnSync } from "node:child_process";
// eslint-disable-next-line no-restricted-imports -- Only tests import this, and they build their fixtures synchronously
import { writeFileSync } from "node:fs";
import path from "node:path";

/** Runs git in `cwd` as a fixed test identity and returns its trimmed output. */
export function git(
  cwd: string,
  args: readonly string[],
  options?: { readonly isoDate?: string | undefined },
) {
  const result = spawnSync(
    "git",
    ["-c", "user.email=test@example.com", "-c", "user.name=Test", ...args],
    {
      cwd,
      encoding: "utf8",
      env: {
        ...process.env,
        ...(options?.isoDate && {
          GIT_AUTHOR_DATE: options.isoDate,
          GIT_COMMITTER_DATE: options.isoDate,
        }),
      },
    },
  );
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed:\n${result.stderr}`);
  }
  return result.stdout.trim();
}

/** Writes `name`, commits it and returns the new commit's sha. */
export function commitFile(
  repoPath: string,
  name: string,
  message: string,
  isoDate?: string,
) {
  writeFileSync(path.join(repoPath, name), `${message}\n`);
  git(repoPath, ["add", "."]);
  git(repoPath, ["commit", "-m", message], { isoDate });
  return git(repoPath, ["rev-parse", "HEAD"]);
}

/** An orphan branch holding its own unrelated history. */
export function orphanBranch(repoPath: string, name: string) {
  git(repoPath, ["checkout", "--orphan", name]);
  git(repoPath, ["rm", "-rf", "."]);
}
