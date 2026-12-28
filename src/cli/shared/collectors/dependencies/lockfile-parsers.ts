import { npmParser } from "./lockfile-parsers/npm.ts";
import { pnpmParser } from "./lockfile-parsers/pnpm.ts";
import type { LockfileParser } from "./lockfile-parsers/shared/types.ts";
import { yarnParser } from "./lockfile-parsers/yarn.ts";
import { basenameOf } from "./shared/basename-of.ts";

export type { LockfileSummary } from "./lockfile-parsers/shared/types.ts";

/**
 * Every lockfile format repo-dive understands, one entry per package manager.
 * To teach the tool a new manager (cargo's `Cargo.lock`, `bun.lock`,
 * `composer.lock`, …):
 *
 * - add a parser module and append it here;
 * - bump `dependenciesCollector.version` (see `../dependencies.ts`), or commits
 *   that are already collected keep their output without the new lockfiles;
 * - name the manager in that collector's `description`, and where the README and
 *   `docs/specs/04-collectors.md` describe it;
 * - check that the built-in file purposes treat the lockfile as generated, and
 *   add it to `lockfileNames` in `file-purposes/built-in-rules.ts` if not,
 *   bumping `builtInRulesVersion` there if that changes which files are source.
 *
 * The cube and the dashboard are manager-agnostic and need no changes.
 */
const lockfileParsers: readonly LockfileParser[] = [
  pnpmParser,
  npmParser,
  yarnParser,
];

/** The parser claiming `filePath`'s basename, or undefined if none does. */
export const parserForFile = (filePath: string): LockfileParser | undefined =>
  lockfileParsers.find((parser) => parser.fileName === basenameOf(filePath));
