import { Predicate, Result } from "effect";
import { Yaml } from "effect/encoding";

import { countKeys } from "./shared/helpers.ts";
import type { LockfileParser, LockfileSummary } from "./shared/types.ts";

const standardGroups = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
] as const;

/**
 * Parses a pnpm-lock.yaml (v9). The file can hold several YAML documents: pnpm
 * writes a separate one for the package manager it manages for itself
 * (`packageManagerDependencies`), which we skip so its platform binaries don't
 * masquerade as project dependencies. The resolved count comes from the real
 * lockfile document(s)' `packages` graph; the `importers` block is inspected
 * only to tell a real lockfile from pnpm's self-management document. A file
 * with a document that is not valid YAML (a committed merge conflict, say) is
 * skipped as a whole: a count from what did parse would be a wrong one.
 */
export const parsePnpmLockfile = (
  content: string,
): LockfileSummary | undefined => {
  const documents = Result.getOrUndefined(Yaml.parseAll(content));
  if (documents === undefined) {
    return undefined;
  }

  let lockfileVersion = "";
  let resolvedCount = 0;
  let sawLockfile = false;

  for (const root of documents) {
    if (!Predicate.isObject(root)) {
      continue;
    }

    const importerEntries = Predicate.isObject(root["importers"])
      ? Object.values(root["importers"]).filter(Predicate.isObject)
      : [];
    const projectImporters = importerEntries.filter((importer) =>
      standardGroups.some((group) => Object.hasOwn(importer, group)),
    );

    // A document with only `packageManagerDependencies`/`configDependencies`
    // importers is pnpm managing its own version — not project dependencies.
    const isPackageManagerDoc =
      importerEntries.length > 0 &&
      projectImporters.length === 0 &&
      importerEntries.some(
        (importer) =>
          "packageManagerDependencies" in importer ||
          "configDependencies" in importer,
      );
    if (isPackageManagerDoc) {
      continue;
    }

    sawLockfile = true;
    const version = root["lockfileVersion"];
    if (
      lockfileVersion === "" &&
      (typeof version === "string" || typeof version === "number")
    ) {
      lockfileVersion = String(version);
    }
    // `packages` holds one entry per resolved name@version; `snapshots` (peer
    // permutations) is the fallback for formats that omit `packages`.
    resolvedCount +=
      countKeys(root["packages"]) || countKeys(root["snapshots"]);
  }

  if (!sawLockfile) {
    return undefined;
  }
  return {
    packageManager: "pnpm",
    lockfileVersion,
    resolvedCount,
  };
};

export const pnpmParser: LockfileParser = {
  fileName: "pnpm-lock.yaml",
  parse: parsePnpmLockfile,
};
