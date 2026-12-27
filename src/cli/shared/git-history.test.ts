import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { NodeServices } from "@effect/platform-node";
import { expect, it, test } from "@effect/vitest";
import { Effect } from "effect";

import { listCommits, parseGitLog, summarizeCommits } from "./git-history.ts";
import { commitFile, git } from "./git-repo-fixture.ts";

const separator = "\u{1F}";

const sampleLog = [
  [
    "aaa111",
    "Alice",
    "alice@example.com",
    "2026-02-03T04:05:06+00:00",
    // Rebased before landing, so it committed a fortnight after it was written
    "2026-02-17T09:00:00+00:00",
    "Add feature",
  ].join(separator),
  [
    "bbb222",
    "Bob",
    "bob@example.com",
    "2026-01-01T00:00:00+00:00",
    "2026-01-01T00:00:00+00:00",
    "Initial commit",
  ].join(separator),
  "",
].join("\n");

test("parseGitLog extracts commit metadata", () => {
  const commits = parseGitLog(sampleLog);

  expect(commits.length).toBe(2);
  expect(commits[0]).toStrictEqual({
    hash: "aaa111",
    authorName: "Alice",
    authorEmail: "alice@example.com",
    authorDate: "2026-02-03T04:05:06+00:00",
    committerDate: "2026-02-17T09:00:00+00:00",
    subject: "Add feature",
  });
});

test("parseGitLog skips blank lines", () => {
  expect(parseGitLog("\n\n")).toStrictEqual([]);
});

test("summarizeCommits spans the outer edges of both clocks", () => {
  const summary = summarizeCommits(parseGitLog(sampleLog));

  expect(summary).toStrictEqual({
    commitCount: 2,
    authorCount: 2,
    firstCommitDate: "2026-01-01T00:00:00+00:00",
    // The newest commit was authored on 2026-02-03 and landed a fortnight
    // later; the range has to reach the later of the two, so the
    // committer-dated timelines fit inside it.
    lastCommitDate: "2026-02-17T09:00:00+00:00",
  });
});

test("summarizeCommits handles an empty history", () => {
  expect(summarizeCommits([])).toStrictEqual({
    commitCount: 0,
    authorCount: 0,
    firstCommitDate: undefined,
    lastCommitDate: undefined,
  });
});

test("summarizeCommits reaches back to the earliest author date", () => {
  // An imported commit: written long before the history it was grafted into,
  // so the author date is the outer edge at the start and the calendar has to
  // reach it.
  const imported = [
    [
      "ccc333",
      "Carol",
      "carol@example.com",
      "2019-05-05T12:00:00+00:00",
      "2026-01-05T12:00:00+00:00",
      "Import",
    ].join(separator),
    "",
  ].join("\n");

  expect(summarizeCommits(parseGitLog(imported))).toMatchObject({
    firstCommitDate: "2019-05-05T12:00:00+00:00",
    lastCommitDate: "2026-01-05T12:00:00+00:00",
  });
});

test("summarizeCommits compares instants, not strings", () => {
  // Lexicographically "2026-01-01T01:00:00+05:00" sorts after
  // "2026-01-01T00:00:00-05:00", but it is the earlier instant by nine hours.
  const skewed = [
    [
      "d4d4d4",
      "Dan",
      "dan@example.com",
      "2026-01-01T01:00:00+05:00",
      "2026-01-01T01:00:00+05:00",
      "East",
    ].join(separator),
    [
      "e5e5e5",
      "Erin",
      "erin@example.com",
      "2026-01-01T00:00:00-05:00",
      "2026-01-01T00:00:00-05:00",
      "West",
    ].join(separator),
    "",
  ].join("\n");

  expect(summarizeCommits(parseGitLog(skewed))).toMatchObject({
    firstCommitDate: "2026-01-01T01:00:00+05:00",
    lastCommitDate: "2026-01-01T00:00:00-05:00",
  });
});

it.effect("listCommits reads authors through the repository's .mailmap", () => {
  const repoPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-mailmap-"));

  return Effect.gen(function* () {
    git(repoPath, ["init", "-b", "main"]);
    commitFile(repoPath, "a.txt", "Before the mailmap");
    writeFileSync(
      path.join(repoPath, ".mailmap"),
      "Proper Name <proper@example.com> <test@example.com>\n",
    );
    git(repoPath, ["add", ".mailmap"]);
    git(repoPath, ["commit", "-m", "Add mailmap"]);

    const commits = yield* listCommits(repoPath);
    // Both commits, the one predating the file included — the mapping is
    // applied when the history is read, not when it was written.
    expect(
      commits.map(({ authorName, authorEmail }) => [authorName, authorEmail]),
    ).toStrictEqual([
      ["Proper Name", "proper@example.com"],
      ["Proper Name", "proper@example.com"],
    ]);
  }).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        rmSync(repoPath, { recursive: true, force: true });
      }),
    ),
    Effect.provide(NodeServices.layer),
  );
});
