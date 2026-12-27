import { Effect } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { type CommandError, runGit } from "./git.ts";

export type CommitMeta = {
  readonly hash: string;
  readonly authorName: string;
  readonly authorEmail: string;
  /** When the work was written — what charts that count work bin by. */
  readonly authorDate: string;
  /**
   * When the commit took its current shape, i.e. when it became part of the
   * history. Rebases and cherry-picks preserve the author date but reset this
   * one, so only the committer date increases along the first-parent chain —
   * which is why anything measuring the state of the tree over time is
   * positioned by it. See docs/specs/04-collectors.md for the boundary.
   */
  readonly committerDate: string;
  readonly subject: string;
};

/** Separates the fields of a `git log --format` line; spelled `%x1f` there. */
export const gitLogFieldSeparator = "\u{1F}";

// %aN/%aE rather than %an/%ae: author identities go through the repository's
// .mailmap, the way `git shortlog` and `git blame` — and so the survival
// collector — already see them.
const gitLogFormat = ["%H", "%aN", "%aE", "%aI", "%cI", "%s"].join("%x1f");

export const parseGitLog = (stdout: string): CommitMeta[] => {
  const commits: CommitMeta[] = [];

  for (const line of stdout.split("\n")) {
    const [
      hash = "",
      authorName = "",
      authorEmail = "",
      authorDate = "",
      committerDate = "",
      subject = "",
    ] = line.split(gitLogFieldSeparator);

    if (!hash) {
      continue;
    }

    commits.push({
      hash,
      authorName,
      authorEmail,
      authorDate,
      committerDate,
      subject,
    });
  }

  return commits;
};

/**
 * Reads the log of a repository without commits as empty. It only recognizes
 * git's failure when HEAD is left implicit: see `listFirstParentChain` in
 * lineages.ts.
 */
export const succeedIfNoCommitsYet = <R>(
  effect: Effect.Effect<string, CommandError, R>,
): Effect.Effect<string, CommandError, R> =>
  effect.pipe(
    Effect.catchIf(
      (error) =>
        error._tag === "GitCommandError" &&
        error.stderr.includes("does not have any commits yet"),
      () => Effect.succeed(""),
    ),
  );

/** Lists commits reachable from HEAD, newest first. Empty for a repo with no commits. */
export const listCommits = (
  repoRoot: string,
): Effect.Effect<
  CommitMeta[],
  CommandError,
  ChildProcessSpawner.ChildProcessSpawner
> =>
  runGit(["-C", repoRoot, "log", `--format=${gitLogFormat}`]).pipe(
    succeedIfNoCommitsYet,
    Effect.map(parseGitLog),
  );

export type RepoSummary = {
  readonly commitCount: number;
  readonly authorCount: number;
  /**
   * The outer edges of both clocks — the earliest anything was authored and
   * the latest anything landed — so the range covers every commit however it
   * is dated.
   */
  readonly firstCommitDate: string | undefined;
  readonly lastCommitDate: string | undefined;
};

export const summarizeCommits = (
  commits: readonly CommitMeta[],
): RepoSummary => {
  const authorEmails = new Set(commits.map((commit) => commit.authorEmail));
  // Parsed rather than compared as strings: ISO timestamps carry their own UTC
  // offsets, so lexicographic order is not chronological order.
  const dates = commits
    .flatMap((commit) => [commit.authorDate, commit.committerDate])
    .filter((date) => !Number.isNaN(Date.parse(date)))
    .toSorted((left, right) => Date.parse(left) - Date.parse(right));

  return {
    commitCount: commits.length,
    authorCount: authorEmails.size,
    firstCommitDate: dates.at(0),
    lastCommitDate: dates.at(-1),
  };
};
