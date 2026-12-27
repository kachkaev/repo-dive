import { expect, test } from "@effect/vitest";

import type { DashboardData } from "../../data.ts";
import { dashboardDataOf } from "../shared/dashboard-data-fixture.ts";
import { dependenciesSectionOf } from "./dependencies-section.ts";

/** What the collector writes for a commit without any npm manifest or lockfile. */
const emptyRow: DashboardData["dependencies"][number] = {
  sha: "abc",
  date: "2026-01-10T12:00:00+00:00",
  resolved: 0,
  manifestCount: 0,
  directProd: 0,
  directDev: 0,
  directOptional: 0,
  byPackageManager: {},
};

const isShownFor = (dependencies: DashboardData["dependencies"]) =>
  dependenciesSectionOf(dashboardDataOf({ dependencies })) !== undefined;

test("dependencies over time wait for a commit that resolved a package", () => {
  expect(isShownFor([])).toBe(false);
  expect(isShownFor([emptyRow, emptyRow])).toBe(false);
  // Declared but never locked: the direct dependencies section's business.
  expect(isShownFor([{ ...emptyRow, manifestCount: 1, directProd: 3 }])).toBe(
    false,
  );
  // One commit is enough, even if the lockfile is gone by the latest one.
  expect(
    isShownFor([
      emptyRow,
      { ...emptyRow, resolved: 12, byPackageManager: { pnpm: 12 } },
      emptyRow,
    ]),
  ).toBe(true);
});
