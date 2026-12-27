import { expect, test } from "@effect/vitest";

import { decimate } from "./decimate.ts";

/** `count` rows numbered from 0, as objects, which is what the charts pass. */
const rowsOf = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ index }));

const keptOf = (count: number, maxPoints: number) =>
  decimate(rowsOf(count), maxPoints).map((row) => row.index);

test("decimate keeps every row while they fit", () => {
  expect(keptOf(4, 4)).toStrictEqual([0, 1, 2, 3]);
  expect(keptOf(0, 4)).toStrictEqual([]);
});

test("decimate spreads the rows it keeps evenly, from the first to the last", () => {
  // The last row comes on top of the four when the step misses it.
  expect(keptOf(12, 4)).toStrictEqual([0, 3, 6, 9, 11]);

  const kept = keptOf(10_007, 400);
  expect(kept).toHaveLength(401);
  expect(kept.at(-1)).toBe(10_006);
  const steps = kept.slice(1, -1).map((id, index) => id - (kept[index] ?? 0));
  expect(new Set(steps)).toStrictEqual(new Set([25, 26]));
});
