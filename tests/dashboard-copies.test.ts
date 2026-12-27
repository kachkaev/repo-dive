import { readFile } from "node:fs/promises";

import { expect, test } from "@effect/vitest";

/**
 * The files the two dashboards keep as verbatim copies of each other: neither
 * imports from the other, so nothing else stops the copies from drifting apart.
 * Paths are relative to each dashboard's `src/`. Delete this test together with
 * either dashboard.
 */
const verbatimCopies = [
  "app/report-sections/contributors-in-range.ts",
  "app/shared/bar-path.ts",
  "app/shared/category-colors.ts",
  "app/shared/format.ts",
  "app/shared/history-range.ts",
  "app/shared/stacked-series.ts",
  "app/shared/time-axis.ts",
  "scroll-to-hash-target.ts",
  "styles.css",
];

test.each(verbatimCopies)("%s is the same in both dashboards", async (path) => {
  const [effectUi, react] = await Promise.all(
    ["dashboard", "dashboard-react"].map((dashboard) =>
      readFile(new URL(`../${dashboard}/src/${path}`, import.meta.url), "utf8"),
    ),
  );
  expect(
    effectUi === react,
    `dashboard/src/${path} and dashboard-react/src/${path} have drifted apart. Make the same edit in both. If they have to differ from now on, take the file off the list in tests/dashboard-copies.test.ts and say why in dashboard/README.md.`,
  ).toBe(true);
});
