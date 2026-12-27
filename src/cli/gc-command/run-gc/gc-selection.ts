import { type GcPlan, staleCacheEntryCount } from "./gc-plan.ts";

/** One thing to remove, whether asked for with a flag or picked at the prompt. */
export type GcSelection =
  | { readonly kind: "unreachable" }
  | { readonly kind: "offMainline" }
  | { readonly kind: "stale" }
  | { readonly kind: "collector"; readonly name: string };

export type GcSelectionFlags = {
  readonly unreachable?: boolean | undefined;
  readonly offMainline?: boolean | undefined;
  readonly stale?: boolean | undefined;
  /** Comma-separated. */
  readonly collectorNames?: string | undefined;
};

/** What the flags ask for, in the order it is reported; empty without any. */
export const selectionsFromFlags = ({
  unreachable,
  offMainline,
  stale,
  collectorNames,
}: GcSelectionFlags): readonly GcSelection[] => [
  ...(unreachable === true ? [{ kind: "unreachable" } as const] : []),
  ...(offMainline === true ? [{ kind: "offMainline" } as const] : []),
  ...(stale === true ? [{ kind: "stale" } as const] : []),
  ...(collectorNames ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => ({ kind: "collector", name }) as const),
];

type GcSelectionChoice = {
  readonly title: string;
  readonly value: GcSelection;
};

/**
 * What the prompt offers: only what the plan found something for, in the same
 * order as {@link selectionsFromFlags}.
 */
export const listSelectionChoices = (
  plan: GcPlan,
): readonly GcSelectionChoice[] => {
  const choices: GcSelectionChoice[] = [];
  if (plan.unreachableShas.length > 0) {
    choices.push({
      title: `Data for ${plan.unreachableShas.length} commits no longer reachable from HEAD`,
      value: { kind: "unreachable" },
    });
  }
  if (plan.offMainlineOutputs.length > 0) {
    choices.push({
      title: `${plan.offMainlineOutputs.length} snapshot outputs taken off HEAD's first-parent chain (left out of the cube)`,
      value: { kind: "offMainline" },
    });
  }
  if (plan.staleOutputs.length > 0 || plan.staleCacheNamespaces.length > 0) {
    const parts = [
      ...(plan.staleOutputs.length > 0
        ? [`${plan.staleOutputs.length} collector outputs`]
        : []),
      ...(plan.staleCacheNamespaces.length > 0
        ? [`${staleCacheEntryCount(plan)} blob-cache entries`]
        : []),
    ];
    choices.push({
      title: `Stale ${parts.join(" and ")} (old versions or removed collectors)`,
      value: { kind: "stale" },
    });
  }
  for (const [name, count] of [...plan.countsByCollector].toSorted(
    ([left], [right]) => left.localeCompare(right),
  )) {
    choices.push({
      title: `All ${count} outputs of collector "${name}"`,
      value: { kind: "collector", name },
    });
  }
  return choices;
};
