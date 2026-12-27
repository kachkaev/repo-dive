import type { ContributorKind } from "../../../../config.ts";
import { type CommitFacts, factsOf, sumMetric } from "../commit-facts.ts";
import { parseIdentity } from "../parse-identity.ts";
import type {
  ContributorNames,
  ResolvedContributor,
} from "./contributor-names.ts";

type Contributor = {
  /** Position in the list — what commit rows refer to this entry by. */
  index: number;
  email: string;
  name: string;
  url: string | undefined;
  kind: ContributorKind;
};

/** The raw `"Name <email>"` trailers on a commit, in the order git listed them. */
const coAuthorsOf = (commit: CommitFacts): string[] =>
  factsOf(commit, "commits.coAuthor")
    .map((fact) => fact.categories?.["coAuthor"] ?? "")
    .toArray();

/**
 * The commits, and the contributors they refer to by position.
 *
 * The rows are a histogram over commits, so they bin by the author date: the
 * calendar, the monthly bars and the churn bars all count work, and churn in
 * particular has to line up with the survival cohorts, which `git blame`
 * reports on that same clock.
 *
 * No monthly rollup is written: every field of one (commits, AI-assisted
 * commits, added, deleted) is a group-by-month sum over these rows, which
 * the dashboard already loads in full for the commit calendar. Shipping both
 * meant two aggregations to keep in step for no data the second one added.
 * Per-contributor totals are left to the dashboard on the same grounds.
 */
export const buildCommitRows = (
  commits: readonly CommitFacts[], // oldest first
  names: ContributorNames,
) => {
  /**
   * A co-author resolved the same way an author is. An identity with no email
   * (a bare `Co-authored-by: Some Name`) keys off its name instead, so those
   * don't all collapse into one empty-email bucket.
   */
  const resolveCoAuthor = (identity: string) => {
    const { name, email } = parseIdentity(identity);
    return {
      name,
      resolved: names.resolve(email || name, name),
    };
  };

  /**
   * One entry per person, whether they authored commits, only ever helped
   * with someone else's, or both — humans, bots and AI agents alike. The list
   * holds identities and nothing else: commit rows point into it, and the
   * dashboard tallies, ranks and caps contributors over whatever range of the
   * history it shows — totals precomputed here would only fit one range of
   * them. For the same reason nobody is left out: whoever leads the last
   * twelve months is often nowhere near the top of the whole history.
   */
  const contributorMap = new Map<string, Contributor>();

  /**
   * Fetches or creates a contributor's entry.
   *
   * Humans key off their canonical email alone, so an alias group folds every
   * spelling of one person together. Bots and AI agents key off their name too:
   * they share vendor noreply addresses — "Claude Fable 5" and "Claude Opus
   * 4.8" are both `<noreply@anthropic.com>` — and for them the name carries the
   * identity worth telling apart. Giving such a group a `displayName` in the
   * config merges them back into one.
   */
  const contributorFor = (
    resolved: ResolvedContributor,
    observedName: string,
  ): Contributor => {
    const email = resolved.canonicalEmail.toLowerCase();
    const name = names.nameFor(resolved, observedName);
    const key =
      resolved.kind === "human" ? email : `${name.toLowerCase()}\u{1F}${email}`;
    const contributor = contributorMap.get(key) ?? {
      index: contributorMap.size,
      email: resolved.canonicalEmail,
      name,
      url: resolved.url,
      kind: resolved.kind,
    };
    // Someone who only ever co-authored keeps the latest spelling of the
    // trailers; a non-human's is pinned by its key.
    contributor.name = name;
    contributorMap.set(key, contributor);
    return contributor;
  };

  const commitRows = commits.map((commit) => {
    // Resolve first so aliases of one person land in a single entry.
    const author = names.resolve(commit.authorEmail, commit.authorName);
    const contributor = contributorFor(author, commit.authorName).index;
    const coAuthors = coAuthorsOf(commit).map(resolveCoAuthor);

    // Only cross-kind help is recorded: a human thanking a human (or one agent
    // crediting another) is ordinary collaboration, and what the contributors
    // chart shows is the traffic *between* kinds. Crediting yourself is
    // same-kind by definition, so that one check covers it too. The set dedupes
    // a trailer repeated within one commit — help given twice is still one
    // commit helped.
    const helpers = new Set<number>();
    for (const { name, resolved } of coAuthors) {
      if (resolved.kind !== author.kind) {
        helpers.add(contributorFor(resolved, name).index);
      }
    }

    return {
      sha: commit.sha.slice(0, 10),
      date: commit.authoredAt,
      contributor,
      kind: author.kind,
      ai: coAuthors.some(({ resolved }) => resolved.kind === "ai"),
      added: sumMetric(commit, "churn.added"),
      deleted: sumMetric(commit, "churn.deleted"),
      // Left out when empty, which is most commits, so the JSON stays lean.
      ...(helpers.size > 0 && { helpers: [...helpers] }),
    };
  });

  // Map order is insertion order, which is index order.
  const contributors = contributorMap
    .values()
    .map(({ email, name, url, kind }) => ({ email, name, url, kind }))
    .toArray();

  return { commitRows, contributors };
};
