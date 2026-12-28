import type { ResolvedConfig } from "../../config.ts";
import { normalizeContributorName } from "../../contributor-identity.ts";
import type { CommitFacts } from "../commit-facts.ts";
import { inferAliases } from "./infer-aliases.ts";

type ResolveContributor = ResolvedConfig["resolveContributor"];

export type ResolvedContributor = ReturnType<ResolveContributor>;

export type ContributorNames = {
  /** Resolves an email (and the name beside it) to one contributor identity. */
  readonly resolve: ResolveContributor;
  /** What the contributors list calls someone, given a name spelled for them. */
  readonly nameFor: (
    resolved: ResolvedContributor,
    observedName: string,
  ) => string;
  /** The survival band the lines or files of a raw author email belong to. */
  readonly survivalLabelOf: (email: string) => string;
};

/**
 * Series labels non-human contributors fold into in survival data. The
 * dashboard matches these literal strings to color the bands with the
 * reserved kind colors, so change them in both places or not at all.
 */
const kindGroupLabels = { bot: "Bots", ai: "AI agents" } as const;

/**
 * The name as spelled on this commit (author line or trailer): a configured
 * displayName wins, otherwise the observed spelling, tidied so a bot's
 * `[bot]` suffix doesn't double up with its kind badge. Falls back to the
 * resolved label (the canonical email's username) for an identity git never
 * spelled a name for.
 */
const nameOf = (resolved: ResolvedContributor, observedName: string): string =>
  resolved.displayName ??
  (observedName ? normalizeContributorName(observedName) : resolved.label);

/** Works out who is who, and what each is called, over the whole history. */
export const nameContributors = (
  configuredResolve: ResolveContributor,
  commits: readonly CommitFacts[], // oldest first
): ContributorNames => {
  // Every identity resolves through here, so the alias groups the history
  // spells out on its own reach every chart alike — see `infer-aliases.ts`.
  const resolve = inferAliases(
    configuredResolve,
    commits.map((commit) => ({
      name: commit.authorName,
      email: commit.authorEmail,
    })),
  );

  /** Raw email → the name git spelled beside it, for kind derivation. */
  const nameByEmail = new Map<string, string>();
  /**
   * Canonical email → the name that identity's chart bands carry. Keyed by the
   * canonical email so every alias of one person names the same band, and
   * written in commit order (oldest first) so the newest spelling wins — the
   * rule the contributors list in `commit-rows.ts` follows too.
   */
  const nameByCanonicalEmail = new Map<string, string>();
  for (const commit of commits) {
    if (!commit.authorName) {
      continue;
    }
    nameByEmail.set(commit.authorEmail.toLowerCase(), commit.authorName);
    const resolved = resolve(commit.authorEmail, commit.authorName);
    nameByCanonicalEmail.set(
      resolved.canonicalEmail.toLowerCase(),
      nameOf(resolved, commit.authorName),
    );
  }

  const nameFor = (
    resolved: ResolvedContributor,
    observedName: string,
  ): string =>
    // A human goes by the name on their own commits, as their survival bands
    // do, so a trailer that spells it differently doesn't rename them.
    (resolved.kind === "human"
      ? nameByCanonicalEmail.get(resolved.canonicalEmail.toLowerCase())
      : undefined) ?? nameOf(resolved, observedName);

  /**
   * Non-human contributors fold into one series per kind in the survival
   * charts: individual bots/agents rarely matter there, and grouping them
   * server-side lets the dashboard color the bands with the reserved kind
   * colors without needing a label → kind mapping of its own.
   *
   * Survival facts carry only the author's email, so both halves of a band's
   * label have to come back from the commits. Kind derivation reads the name —
   * "Claude <noreply@anthropic.com>" is an AI agent by its name alone — and the
   * bands humans get are named after the person rather than their address, so a
   * published report doesn't spell out an address for every top contributor.
   * Feeding the names the commits already carry makes a band fold, and read,
   * exactly the way the contributors list treats the same person.
   */
  const survivalLabelOf = (email: string): string => {
    const resolved = resolve(email, nameByEmail.get(email.toLowerCase()));
    if (resolved.kind !== "human") {
      return kindGroupLabels[resolved.kind];
    }
    // Two people who spell their name identically share a band, the way the
    // kind groups above do — a name is what the chart shows, so it is also what
    // it can tell apart. `contributors.aliases` is the lever for splitting or
    // merging them on purpose, and the contributors table still lists each of
    // them with their own email. The label covers the person git blame credits
    // lines to whose own commits were never sampled: no name was ever observed.
    return (
      nameByCanonicalEmail.get(resolved.canonicalEmail.toLowerCase()) ??
      resolved.label
    );
  };

  return { resolve, nameFor, survivalLabelOf };
};
