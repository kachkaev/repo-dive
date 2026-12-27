import { expect, test } from "@effect/vitest";

import type { DashboardData } from "../../data.ts";
import { dashboardDataOf } from "../shared/dashboard-data-fixture.ts";
import { directDependenciesSectionOf } from "./direct-dependencies-section.ts";

/** A commit without any manifest, written before manifests were counted. */
const legacyRow: DashboardData["dependencies"][number] = {
  sha: "abc",
  date: "2026-01-10T12:00:00+00:00",
  resolved: 0,
  directProd: 0,
  directDev: 0,
  directOptional: 0,
  byPackageManager: {},
};

/** What the collector writes today for a commit without any manifest. */
const emptyRow = { ...legacyRow, manifestCount: 0 };

const isShownFor = (dependencies: DashboardData["dependencies"]) =>
  directDependenciesSectionOf(dashboardDataOf({ dependencies })) !== undefined;

test("direct dependencies wait for a commit with a package.json", () => {
  expect(isShownFor([])).toBe(false);
  expect(isShownFor([emptyRow, emptyRow])).toBe(false);
  // A package.json that declares nothing still says something about the repo.
  expect(
    isShownFor([emptyRow, { ...emptyRow, manifestCount: 1 }, emptyRow]),
  ).toBe(true);
});

test("direct dependencies show for data written before manifests were counted", () => {
  expect(isShownFor([legacyRow])).toBe(false);
  for (const kind of ["directProd", "directDev", "directOptional"] as const) {
    expect(isShownFor([{ ...legacyRow, [kind]: 1 }])).toBe(true);
  }
});
