/**
 * What one cell of the commit calendar stacks, copied from the React
 * `activity-calendar.tsx`: a day's parts by author kind, and their heights in
 * whole pixels.
 */
import type { ContributorKind } from "../../data.ts";
import type { CalendarKindFilter, DayTotal } from "./day-totals.ts";
import { cellSize } from "./strip-layout.ts";

/**
 * An AI-assisted slice projecting to fewer pixels than this folds into its
 * plain segment — a sub-2px hatch reads as noise, and the tooltip keeps the
 * exact count either way.
 */
const hatchFoldPx = 2;

export type StackPart = {
  kind: ContributorKind;
  hatched: boolean;
  value: number;
};

/**
 * A day's stack for the active filter, top-down: human (plain, then the
 * AI-assisted slice hatched) → AI agent → bot. Filtering never changes the
 * rule — a single-kind view simply has fewer parts. Hatched slices thinner
 * than {@link hatchFoldPx} fold into their plain segment.
 */
export const stackPartsOf = (
  day: DayTotal,
  filter: CalendarKindFilter,
): StackPart[] => {
  const parts: StackPart[] = [];
  if (filter === "all" || filter === "human") {
    parts.push(
      { kind: "human", hatched: false, value: day.human - day.humanAi },
      { kind: "human", hatched: true, value: day.humanAi },
    );
  }
  if (filter === "all" || filter === "ai") {
    parts.push({ kind: "ai", hatched: false, value: day.agent });
  }
  if (filter === "all" || filter === "bot") {
    parts.push({ kind: "bot", hatched: false, value: day.bot });
  }
  const kept = parts.filter((part) => part.value > 0);

  const sum = kept.reduce((total, part) => total + part.value, 0);
  if (sum === 0) {
    return [];
  }
  const folded: StackPart[] = [];
  for (const part of kept) {
    if (part.hatched && (part.value / sum) * cellSize < hatchFoldPx) {
      const host = folded.find(
        (candidate) => candidate.kind === part.kind && !candidate.hatched,
      );
      if (host) {
        host.value += part.value;
      } else {
        folded.push({ ...part, hatched: false });
      }
    } else {
      folded.push({ ...part });
    }
  }
  // Parts are assembled in top-down reading order; the renderer stacks
  // bottom-up, so reverse to put humans at the top and bots at the bottom.
  return folded.toReversed();
};

/**
 * Largest-remainder rounding of part values to pixel heights summing exactly
 * to `size`, with a 1px floor so a present kind never rounds away entirely.
 */
export const roundPartPx = (
  values: readonly number[],
  size: number,
): number[] => {
  const sum = values.reduce((total, value) => total + value, 0);
  if (sum <= 0) {
    return values.map(() => 0);
  }
  const raw = values.map((value) => (value / sum) * size);
  const px = raw.map((value) => Math.floor(value));
  const byRemainder = raw
    .map((value, index) => [value - (px[index] ?? 0), index] as const)
    .toSorted(([left], [right]) => right - left);
  let remaining = size - px.reduce((total, value) => total + value, 0);
  for (const [, index] of byRemainder) {
    if (remaining <= 0) {
      break;
    }
    px[index] = (px[index] ?? 0) + 1;
    remaining -= 1;
  }
  for (const [index, value] of px.entries()) {
    if (!(value === 0 && (values[index] ?? 0) > 0)) {
      continue;
    }

    const tallest = px.indexOf(Math.max(...px));
    px[tallest] = (px[tallest] ?? 0) - 1;
    px[index] = 1;
  }
  return px;
};
