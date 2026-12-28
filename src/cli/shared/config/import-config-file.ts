import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { Effect, Predicate, Schema } from "effect";

import { causeMessage } from "../cause-message.ts";
import { pathExists } from "../path-exists.ts";

/** Config file names, in resolution order. First match wins. */
const configFileNames = [
  "repo-dive.config.ts",
  "repo-dive.config.mts",
  "repo-dive.config.mjs",
  "repo-dive.config.js",
];

/** The path of the analyzed repository's config file, if it has one. */
export const findConfigFile = Effect.fnUntraced(function* (repoRoot: string) {
  for (const fileName of configFileNames) {
    const candidate = path.join(repoRoot, fileName);
    if (yield* pathExists(candidate)) {
      return candidate;
    }
  }
  return;
});

const isRepoDiveSpecifier = (specifier: string): boolean =>
  specifier === "repo-dive" || specifier.startsWith("repo-dive/");

/** `ERR_MODULE_NOT_FOUND` from `import`, `MODULE_NOT_FOUND` from `require`. */
const isModuleNotFoundError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error.code === "ERR_MODULE_NOT_FOUND" || error.code === "MODULE_NOT_FOUND");

let selfResolutionFallbackRegistered = false;

/**
 * Lets a config import `repo-dive/config` even when the analyzed repository
 * has no `node_modules` to resolve it from — a bare clone in CI, say. Node
 * resolves a bare specifier relative to the importing file, so the import
 * would otherwise die on a package it only needs for types: `defineConfig` is
 * an identity function.
 *
 * The hook lets Node try the repository's own resolution first, so a repo-dive
 * installed there still wins, and only when that fails re-resolves the
 * specifier as if this very module had imported it — against the running
 * installation's own `exports`. Anything but a `repo-dive` specifier, and any
 * other failure, passes through untouched. Registered once per process, and
 * only once a config file is actually about to be imported.
 */
const registerSelfResolutionFallback = (): void => {
  if (selfResolutionFallbackRegistered) {
    return;
  }
  // eslint-disable-next-line unicorn/no-top-level-assignment-in-function -- A module-level flag is the point: the hook must be registered once per process
  selfResolutionFallbackRegistered = true;
  registerHooks({
    resolve: (specifier, context, nextResolve) => {
      try {
        return nextResolve(specifier, context);
      } catch (error) {
        if (!isRepoDiveSpecifier(specifier) || !isModuleNotFoundError(error)) {
          throw error;
        }
        try {
          return nextResolve(specifier, {
            ...context,
            parentURL: import.meta.url,
          });
        } catch {
          // The original error names the repository's file, which is what the
          // user can act on; the retry's would blame repo-dive's own files.
          throw error;
        }
      }
    },
  });
};

/** `repo-dive.config.*` exists but could not be imported. */
export class ConfigImportError extends Schema.TaggedError<ConfigImportError>()(
  "ConfigImportError",
  {
    configPath: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to load ${path.basename(this.configPath)}: ${causeMessage(
      this.cause,
    )}`;
  }
}

/**
 * Imports a config file and returns its default export, `undefined` when it
 * has none. A `repo-dive/config` import the repository cannot resolve itself
 * falls back to this installation (see {@link registerSelfResolutionFallback}).
 */
export const importConfigFile = Effect.fnUntraced(function* (
  configPath: string,
): Effect.fn.Return<unknown, ConfigImportError> {
  yield* Effect.sync(registerSelfResolutionFallback);
  const module = yield* Effect.tryPromise({
    try: (): Promise<unknown> => import(pathToFileURL(configPath).href),
    catch: (cause) => new ConfigImportError({ configPath, cause }),
  });
  return Predicate.hasProperty(module, "default") ? module.default : undefined;
});
