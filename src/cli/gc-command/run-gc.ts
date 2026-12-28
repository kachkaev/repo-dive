import { Console, Effect, type Terminal } from "effect";
import { Prompt } from "effect/cli";
import type { ChildProcessSpawner } from "effect/process";

import { resolveRepoRoot } from "../shared/git.ts";
import { buildGcPlan } from "./run-gc/gc-plan.ts";
import { applyRemoval, resolveRemoval } from "./run-gc/gc-removal.ts";
import {
  type GcSelection,
  type GcSelectionFlags,
  listSelectionChoices,
  selectionsFromFlags,
} from "./run-gc/gc-selection.ts";

/** Human-readable size, e.g. "3.4 MB". */
const formatBytes = (bytes: number): string => {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${unitIndex === 0 ? value : value.toFixed(1)} ${units[unitIndex]}`;
};

export const runGc = Effect.fn("runGc")(function* ({
  repoPath,
  dryRun = false,
  yes = false,
  ...selectionFlags
}: GcSelectionFlags & {
  readonly repoPath: string;
  readonly dryRun?: boolean | undefined;
  readonly yes?: boolean | undefined;
}): Effect.fn.Return<
  void,
  Error | Terminal.QuitError,
  Prompt.Environment | ChildProcessSpawner.ChildProcessSpawner
> {
  const repoRoot = yield* resolveRepoRoot(repoPath);
  const plan = yield* buildGcPlan(repoRoot);

  let selections = selectionsFromFlags(selectionFlags);
  if (selections.length === 0) {
    // Interactive mode: show what exists and let the user pick.
    const choices = listSelectionChoices(plan);
    if (choices.length === 0) {
      yield* Console.log("Catalog is clean — nothing to garbage-collect.");
      return;
    }

    // A Ctrl-C quit fails with Terminal.QuitError, which the CLI runner
    // turns into a clean interrupt (exit code 130).
    selections = yield* Prompt.run(
      Prompt.MultiSelect<GcSelection>({
        message: "What should be removed from the catalog?",
        choices,
      }),
    );
    if (selections.length === 0) {
      yield* Console.log("Nothing selected — catalog left untouched.");
      return;
    }
  }

  const removal = yield* resolveRemoval(plan, selections);
  if (removal.paths.size === 0 && removal.cacheNamespaces.length === 0) {
    yield* Console.log("Nothing to garbage-collect.");
    return;
  }

  const summary = `Removing ${removal.descriptions.join(", ")}.`;
  if (dryRun) {
    yield* Console.log(`[dry-run] ${summary}`);
    return;
  }

  if (!yes) {
    const confirmed = yield* Prompt.run(
      Prompt.Confirm({ message: summary.replace(/\.$/, "?") }),
    );
    if (!confirmed) {
      yield* Console.log("Aborted — catalog left untouched.");
      return;
    }
  }

  const { prunedCommitDirs, cacheBytesReclaimed } = yield* applyRemoval(
    plan,
    removal,
  );

  yield* Console.log(
    `${summary}${prunedCommitDirs > 0 ? ` Pruned ${prunedCommitDirs} empty commit folders.` : ""}` +
      `${cacheBytesReclaimed > 0 ? ` Blob cache shrank by ${formatBytes(cacheBytesReclaimed)}.` : ""} ` +
      "Run `repo-dive index` to refresh rollups.",
  );
});
