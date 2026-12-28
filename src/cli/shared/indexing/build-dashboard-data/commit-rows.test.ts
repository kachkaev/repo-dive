import { describe, expect, test } from "@effect/vitest";

import type { RepoDiveConfig } from "../../../../config.ts";
import { resolveConfig } from "../../config.ts";
import type { CommitFacts } from "../commit-facts.ts";
import { makeCommitFacts } from "../commit-facts-fixture.ts";
import { buildCommitRows } from "./commit-rows.ts";
import { nameContributors } from "./contributor-names.ts";

type Aliases = NonNullable<RepoDiveConfig["contributors"]>["aliases"];

const build = (commits: readonly CommitFacts[], aliases: Aliases = []) => {
  const { resolveContributor } = resolveConfig(
    { contributors: { aliases } },
    "/repo",
  );
  const names = nameContributors(resolveContributor, commits);
  return { ...buildCommitRows(commits, names), names };
};

const coAuthoredBy = (...identities: string[]) =>
  identities.map((coAuthor) => ({
    metric: "commits.coAuthor",
    value: 1,
    categories: { coAuthor },
  }));

const claudeEmail = "noreply@anthropic.com";
const renovate = {
  authorName: "renovate[bot]",
  authorEmail: "29139614+renovate[bot]@users.noreply.github.com",
};

describe("contributor names", () => {
  test("an alias group is one contributor, by the newest name on its commits", () => {
    const { commitRows, contributors, names } = build(
      [
        makeCommitFacts({
          authorName: "alice",
          authorEmail: "Alice@home.example",
        }),
        makeCommitFacts({
          authorName: "Alice Example",
          authorEmail: "alice@work.example",
        }),
      ],
      [["alice@work.example", "alice@home.example"]],
    );
    expect(contributors).toStrictEqual([
      {
        email: "alice@work.example",
        name: "Alice Example",
        url: undefined,
        kind: "human",
      },
    ]);
    expect(commitRows.map((row) => row.contributor)).toStrictEqual([0, 0]);
    expect(names.survivalLabelOf("alice@home.example")).toBe("Alice Example");
  });

  test("addresses the history itself links are one contributor", () => {
    const { contributors, names } = build([
      makeCommitFacts({ authorName: "alice" }),
      makeCommitFacts({
        authorName: "Alice Example",
        authorEmail: "1+alice@users.noreply.github.com",
      }),
    ]);
    expect(contributors.map(({ name }) => name)).toStrictEqual([
      "Alice Example",
    ]);
    expect(names.survivalLabelOf("alice@example.com")).toBe("Alice Example");
  });

  test("neither a nameless commit nor the case of an address renames anyone", () => {
    const { contributors, names } = build([
      makeCommitFacts({ authorEmail: "Alice@Example.com" }),
      makeCommitFacts({ authorName: "", authorEmail: "alice@example.com" }),
    ]);
    expect(contributors.map(({ name }) => name)).toStrictEqual([
      "Alice Example",
    ]);
    expect(names.survivalLabelOf("alice@example.com")).toBe("Alice Example");
  });

  test("a configured displayName and url win over the names on commits", () => {
    const { contributors, names } = build(
      [makeCommitFacts()],
      [
        {
          emails: ["alice@example.com"],
          displayName: "Alice E.",
          url: "https://alice.example",
        },
      ],
    );
    expect(contributors).toStrictEqual([
      {
        email: "alice@example.com",
        name: "Alice E.",
        url: "https://alice.example",
        kind: "human",
      },
    ]);
    expect(names.survivalLabelOf("alice@example.com")).toBe("Alice E.");
  });

  test("a trailer does not rename a human who has commits of their own", () => {
    const { contributors } = build([
      makeCommitFacts(),
      makeCommitFacts({
        ...renovate,
        facts: coAuthoredBy("ally <alice@example.com>"),
      }),
    ]);
    expect(contributors.map(({ name }) => name)).toStrictEqual([
      "Alice Example",
      "Renovate",
    ]);
  });

  test("a human who only ever co-authored goes by the latest trailer", () => {
    const { contributors } = build([
      makeCommitFacts({
        ...renovate,
        facts: coAuthoredBy("bob <bob@example.com>"),
      }),
      makeCommitFacts({
        ...renovate,
        facts: coAuthoredBy("Bob Example <bob@example.com>"),
      }),
    ]);
    expect(contributors.map(({ name }) => name)).toStrictEqual([
      "Renovate",
      "Bob Example",
    ]);
  });

  test("AI agents sharing an address are told apart by name", () => {
    const { contributors } = build([
      makeCommitFacts({
        facts: coAuthoredBy(
          `Claude Fable 5 <${claudeEmail}>`,
          `Claude Opus 4.8 <${claudeEmail}>`,
        ),
      }),
      makeCommitFacts({
        facts: coAuthoredBy(`claude fable 5 <${claudeEmail}>`),
      }),
    ]);
    expect(
      contributors.map(({ name, email, kind }) => [name, email, kind]),
      "the case of a name does not count, and its last spelling is shown",
    ).toStrictEqual([
      ["Alice Example", "alice@example.com", "human"],
      ["claude fable 5", claudeEmail, "ai"],
      ["Claude Opus 4.8", claudeEmail, "ai"],
    ]);
  });

  test("a displayName merges the agents behind one address", () => {
    const { contributors } = build(
      [
        makeCommitFacts({
          facts: coAuthoredBy(
            `Claude Fable 5 <${claudeEmail}>`,
            `Claude Opus 4.8 <${claudeEmail}>`,
          ),
        }),
      ],
      [{ emails: [claudeEmail], displayName: "Claude" }],
    );
    expect(contributors.map(({ name }) => name)).toStrictEqual([
      "Alice Example",
      "Claude",
    ]);
  });
});

describe("survival bands", () => {
  test("bots and AI agents fold into one band per kind", () => {
    const { names } = build([
      makeCommitFacts(renovate),
      // An agent by its name alone: the address says nothing.
      makeCommitFacts({
        authorName: "Claude Code",
        authorEmail: "agent@example.com",
      }),
    ]);
    expect(names.survivalLabelOf(renovate.authorEmail)).toBe("Bots");
    expect(names.survivalLabelOf("Agent@example.com")).toBe("AI agents");
  });

  test("someone with no sampled commits goes by their email's username", () => {
    const { names } = build([makeCommitFacts()]);
    expect(names.survivalLabelOf("zoe@example.com")).toBe("zoe");
  });
});

describe("helpers", () => {
  test("only co-authors of another kind count, once per commit", () => {
    const { commitRows, contributors } = build([
      makeCommitFacts({
        facts: coAuthoredBy(
          "Bob <bob@example.com>",
          `Claude Opus 4.8 <${claudeEmail}>`,
          `Claude Opus 4.8 <${claudeEmail}>`,
          "renovate[bot] <29139614+renovate[bot]@users.noreply.github.com>",
        ),
      }),
      makeCommitFacts({
        authorName: "Claude Opus 4.8",
        authorEmail: claudeEmail,
        facts: coAuthoredBy(
          `Claude Fable 5 <${claudeEmail}>`,
          "Alice Example <alice@example.com>",
        ),
      }),
    ]);
    expect(contributors.map(({ name }) => name)).toStrictEqual([
      "Alice Example",
      "Claude Opus 4.8",
      "Renovate",
    ]);
    expect(
      commitRows.map(({ contributor, helpers }) => ({ contributor, helpers })),
    ).toStrictEqual([
      { contributor: 0, helpers: [1, 2] },
      { contributor: 1, helpers: [0] },
    ]);
  });

  test("`ai` marks AI co-authors, whoever the author is", () => {
    const { commitRows } = build([
      makeCommitFacts({ facts: coAuthoredBy("Bob <bob@example.com>") }),
      makeCommitFacts({
        authorName: "Claude Opus 4.8",
        authorEmail: claudeEmail,
        facts: coAuthoredBy(`Claude Fable 5 <${claudeEmail}>`),
      }),
    ]);
    expect(commitRows.map(({ ai }) => ai)).toStrictEqual([false, true]);
    expect(commitRows[0]).not.toHaveProperty("helpers");
  });

  test("co-authors without an email stay apart", () => {
    const { contributors } = build([
      makeCommitFacts({ ...renovate, facts: coAuthoredBy("Bob", "Carol") }),
    ]);
    expect(contributors.map(({ name }) => name)).toStrictEqual([
      "Renovate",
      "Bob",
      "Carol",
    ]);
  });
});

test("commit rows sit at the author date and sum the commit's churn", () => {
  const { commitRows } = build([
    makeCommitFacts({
      sha: "0123456789abcdef",
      authoredAt: "2026-01-01T00:00:00Z",
      committedAt: "2026-02-01T00:00:00Z",
      facts: [
        { metric: "churn.added", value: 3 },
        { metric: "churn.added", value: 4 },
        { metric: "churn.deleted", value: 2 },
      ],
    }),
  ]);
  expect(commitRows).toStrictEqual([
    {
      sha: "0123456789",
      date: "2026-01-01T00:00:00Z",
      contributor: 0,
      kind: "human",
      ai: false,
      added: 7,
      deleted: 2,
    },
  ]);
});
