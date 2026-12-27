import { expect, test } from "@effect/vitest";

import { roundPartPx, stackPartsOf } from "./cell-stack.ts";

test("stackPartsOf stacks bots at the bottom and folds a thin hatch", () => {
  const day = { human: 6, humanAi: 3, bot: 2, agent: 1 };
  expect(stackPartsOf(day, "all")).toStrictEqual([
    { kind: "bot", hatched: false, value: 2 },
    { kind: "ai", hatched: false, value: 1 },
    { kind: "human", hatched: true, value: 3 },
    { kind: "human", hatched: false, value: 3 },
  ]);
  expect(stackPartsOf(day, "bot")).toStrictEqual([
    { kind: "bot", hatched: false, value: 2 },
  ]);
  // One assisted commit in 20 projects to half a pixel: it folds into the
  // plain human segment.
  expect(
    stackPartsOf({ human: 20, humanAi: 1, bot: 0, agent: 0 }, "human"),
  ).toStrictEqual([{ kind: "human", hatched: false, value: 20 }]);
  expect(
    stackPartsOf({ human: 0, humanAi: 0, bot: 4, agent: 0 }, "ai"),
  ).toStrictEqual([]);
});

test("roundPartPx fills the cell exactly and keeps every present part", () => {
  expect(roundPartPx([1, 1, 1], 10)).toStrictEqual([4, 3, 3]);
  expect(roundPartPx([100, 1], 10)).toStrictEqual([9, 1]);
  expect(roundPartPx([0, 0], 10)).toStrictEqual([0, 0]);
});
