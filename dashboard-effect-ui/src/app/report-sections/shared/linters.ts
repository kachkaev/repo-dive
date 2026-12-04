import type { Linter } from "../../../data.ts";

/**
 * Each linter's color, in legend order. The loose-ends lines and the
 * most-suppressed rules' bars share it, so one linter reads the same in both
 * charts. oxlint is not green: it would sit next to eslint's red, a pair
 * red-green color blindness merges.
 */
export const linterColors: Readonly<Record<Linter, string>> = {
  eslint: "var(--series-6)",
  oxlint: "var(--series-5)",
};

export const linters: readonly Linter[] = ["eslint", "oxlint"];
