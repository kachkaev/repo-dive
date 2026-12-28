import path from "node:path";

import { Effect, type FileSystem, Schema } from "effect";

import { causeMessage } from "./cause-message.ts";
import {
  type ConfigImportError,
  findConfigFile,
  importConfigFile,
} from "./config/import-config-file.ts";
import {
  configError,
  resolveConfig,
  type ResolvedConfig,
} from "./config/resolve-config.ts";

export {
  defaultCatalogDirName,
  resolveConfig,
  type ResolvedConfig,
} from "./config/resolve-config.ts";
export { normalizeContributorName } from "./contributor-identity.ts";

/**
 * Default port for the dashboard server. 2141 spells "DIVE" in Scrabble tile
 * values (D=2, I=1, V=4, E=1) — a nod to the project name. It sits in the
 * registered range and below the OS ephemeral range (Linux 32768+, macOS
 * 49152+), so it won't randomly clash with outbound-connection source ports,
 * and IANA has no service assigned to it.
 */
export const defaultDashboardPort = 2141;

/** `repo-dive.config.*` was imported but does not describe a valid config. */
class InvalidConfigError extends Schema.TaggedError<InvalidConfigError>()(
  "InvalidConfigError",
  {
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return causeMessage(this.cause);
  }
}

/**
 * Loads `repo-dive.config.*` from the analyzed repo root, if present.
 *
 * `.ts` config relies on Node's built-in type stripping (unflagged on Node
 * ≥ 22.18); on older runtimes, use a `.mjs`/`.js` config instead. Returns
 * the zero-config defaults when no file is found.
 */
export const loadConfig = Effect.fn("loadConfig")(function* (
  repoRoot: string,
): Effect.fn.Return<
  ResolvedConfig,
  ConfigImportError | InvalidConfigError,
  FileSystem.FileSystem
> {
  const configPath = yield* findConfigFile(repoRoot);
  if (configPath === undefined) {
    return resolveConfig({}, repoRoot);
  }

  const raw = yield* importConfigFile(configPath);
  if (raw === undefined) {
    return yield* new InvalidConfigError({
      cause: configError(
        `${path.basename(configPath)} must \`export default defineConfig(...)\`.`,
      ),
    });
  }

  return yield* Effect.try({
    try: () => resolveConfig(raw, repoRoot),
    catch: (cause) => new InvalidConfigError({ cause }),
  });
});
