import type { ContributorKind } from "../../config.ts";

/** "12345+alice@users.noreply.github.com" → "alice"; other emails unchanged. */
export const prettifyAuthorEmail = (email: string): string => {
  const match = /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/.exec(email);
  return match?.[1] ?? email;
};

/**
 * The username an address is built around: `alice@example.com` → `alice`. What
 * a chart falls back to when nobody's name is known, so a published report
 * names people without spelling out an address anyone can scrape.
 *
 * `undefined` when there is no username to take — an identity that is not an
 * address at all (a bare `Co-authored-by: Some Name`, or an already-prettified
 * noreply handle), which is then shown as it stands.
 */
export const usernameFromEmail = (email: string): string | undefined => {
  const at = email.indexOf("@");
  return at > 0 ? email.slice(0, at) : undefined;
};

/** Automation bots — commits that don't reflect authored work. */
const botPattern = /\brenovate\b|\bdependabot\b|github-actions|\[bot\]/i;
/**
 * A trailing "bot" word in the display name — `Release bot`, `deploy-bot`.
 * Requires a space or hyphen before it so ordinary names that merely end in
 * those letters, like `Kate Talbot`, stay human.
 */
const botNameSuffixPattern = /[\s-]bot$/i;
/**
 * Names AI coding agents sign with, matched against the display name as whole
 * words so a human name that merely contains one stays human — `Sam Devine`
 * is not Devin, `Kai Haider` is not aider. `coderabbit` is anchored on
 * the left only because the agent signs as `coderabbitai`. Claude and Devin
 * are ordinary given names even as whole words, so those two only count with
 * the agent/model word agents append (`Claude Opus 4.5`, `Devin AI`).
 */
const aiNamePattern =
  /\bcopilot\b|\bcursor\b|\bchatgpt\b|\bcodex\b|\bopenai\b|\bgemini\b|\baider\b|\bcoderabbit|\bcodegen\b|\bsweep\b|\bwindsurf\b|\bclaude[\s.-]?(?:ai|code|opus|sonnet|haiku|fable|mythos|\d)\b|\bdevin[\s.-]?ai\b/i;
/**
 * Mailboxes agents commit under — always agent-specific addresses, never a
 * bare vendor domain: `alice@openai.com` is an employee, not an agent, which
 * is why product names are never matched against the email side.
 */
const aiEmailPattern =
  /(?:claude|noreply)@anthropic\.com|(?:chatgpt|codex|noreply)@openai\.com/i;

/** `"Name <email>"` → `"Name"`; identities without an email part are used as-is. */
const identityName = (identity: string): string =>
  identity.replace(/\s*<[^<>]*>\s*$/, "").trim();

/** Classifies a `"Name <email>"` identity when the config leaves `kind` unset. */
export const deriveContributorKind = (identity: string): ContributorKind => {
  const name = identityName(identity);
  return botPattern.test(identity) || botNameSuffixPattern.test(name)
    ? "bot"
    : aiNamePattern.test(name) || aiEmailPattern.test(identity)
      ? "ai"
      : "human";
};

/**
 * Tidies an auto-derived name for display. The kind badge (🤖 / ✨) already
 * marks bots and AI agents, so the `[bot]` suffix GitHub bakes into author names
 * is redundant double-labeling: `renovate[bot]` reads better as `Renovate`.
 * Strips a trailing `[bot]` and capitalizes the leading letter; leaves names
 * without the suffix (ordinary people, configured display names) untouched.
 */
export const normalizeContributorName = (name: string): string => {
  const stripped = name.replace(/\s*\[bot\]$/i, "");
  if (stripped === name || stripped === "") {
    return name;
  }
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
};

/** A contributor's canonical, display-ready identity after alias resolution. */
export type ResolvedContributor = {
  /** Prettified canonical email — shown in the contributors table's email column. */
  readonly canonicalEmail: string;
  /**
   * What to call this contributor when no name has been observed for them:
   * `displayName` if set, else the canonical email's username. Charts prefer
   * the name spelled on the person's commits (see `nameOf` in indexing.ts) and
   * only fall back here — for someone git blame credits lines to whose commits
   * were never sampled, say.
   */
  readonly label: string;
  /** Explicit display-name override from the config, if any. */
  readonly displayName: string | undefined;
  /** Profile URL from the config, if any. */
  readonly url: string | undefined;
  /** Explicit or auto-derived contributor kind. */
  readonly kind: ContributorKind;
  /** Whether one of the config's alias groups lists this identity. */
  readonly aliased: boolean;
};

/** Per-group metadata keyed by every email (and handle) in the group. */
export type AliasEntry = {
  readonly canonicalEmail: string;
  readonly displayName: string | undefined;
  readonly url: string | undefined;
  readonly kind: ContributorKind | undefined;
};

/**
 * Resolves a commit author's email (and optional name) to a contributor, given
 * the config's alias groups keyed by lowercase email or handle.
 */
export const resolveContributor = (
  aliases: ReadonlyMap<string, AliasEntry>,
  email: string,
  name: string | undefined,
): ResolvedContributor => {
  const entry =
    aliases.get(email.toLowerCase()) ??
    aliases.get(prettifyAuthorEmail(email).toLowerCase());
  const canonicalEmail = prettifyAuthorEmail(entry?.canonicalEmail ?? email);
  return {
    canonicalEmail,
    label:
      entry?.displayName ??
      normalizeContributorName(
        usernameFromEmail(canonicalEmail) ?? canonicalEmail,
      ),
    displayName: entry?.displayName,
    url: entry?.url,
    kind: entry?.kind ?? deriveContributorKind(`${name ?? ""} <${email}>`),
    aliased: entry !== undefined,
  };
};
