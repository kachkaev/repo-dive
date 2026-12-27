import { expect, test } from "@effect/vitest";

import {
  contributorColors,
  customPurposeColors,
  languageColors,
  unknownTypeColors,
} from "./category-colors.ts";
import { kindColors } from "./contributor-kinds.ts";
import { dashboardDataOf } from "./dashboard-data-fixture.ts";
import { survivalColorScalesOf } from "./survival-colors.ts";

/** A survival sample that ranks contributors, and languages if given. */
const survivalRowOf = (
  byContributor: Record<string, number>,
  byLanguage: Record<string, number> = {},
) => ({
  sha: "abc",
  date: "2026-03-01T12:00:00+00:00",
  byCohort: {},
  byContributor,
  byLanguage,
});

test("contributors take the palette in the lines chart's rank order", () => {
  const { contributorColorOf } = survivalColorScalesOf(
    dashboardDataOf({
      survival: [
        // Only the latest sample ranks.
        survivalRowOf({ Alice: 1, Bob: 9 }),
        survivalRowOf({ Bob: 10, Other: 99, Alice: 30 }),
      ],
      fileSurvival: [survivalRowOf({ Carol: 50, Bob: 5 })],
    }),
  );
  expect(contributorColorOf("Alice", 7)).toBe(contributorColors[0]);
  expect(contributorColorOf("Bob", 7)).toBe(contributorColors[1]);
  // Known from the files chart only: after everyone in the lines chart, even
  // though Carol leads the files.
  expect(contributorColorOf("Carol", 0)).toBe(contributorColors[2]);
  // In no latest sample: the caller's rank, past the slots already taken.
  expect(contributorColorOf("Dave", 1)).toBe(contributorColors[4]);
});

test("bots and AI agents wear their kind's color and take no contributor's slot", () => {
  const { contributorColorOf } = survivalColorScalesOf(
    dashboardDataOf({
      survival: [survivalRowOf({ Bots: 90, "AI agents": 80, Alice: 10 })],
    }),
  );
  expect(contributorColorOf("Bots", 0)).toBe(kindColors.bot);
  expect(contributorColorOf("AI agents", 1)).toBe(kindColors.ai);
  expect(contributorColorOf("Alice", 2)).toBe(contributorColors[0]);
});

test("languages keep fixed colors and unknown file types share the muted ones", () => {
  const { languageColorOf } = survivalColorScalesOf(
    dashboardDataOf({
      survival: [survivalRowOf({}, { ".json": 5, TypeScript: 3, ".lock": 9 })],
    }),
  );
  expect(languageColorOf("TypeScript", 5)).toBe(languageColors["TypeScript"]);
  expect(languageColorOf(".lock", 5)).toBe(unknownTypeColors[0]);
  expect(languageColorOf(".json", 5)).toBe(unknownTypeColors[1]);
});

test("custom purposes take their own colors in config order", () => {
  const { purposeColorOf } = survivalColorScalesOf(
    dashboardDataOf({
      config: {
        contributors: { maxInCharts: 8 },
        filePurposes: [
          { label: "Production", source: true },
          { label: "Migrations", source: true },
          { label: "AI instructions", source: false },
          { label: "Stories", source: true },
        ],
      },
    }),
  );
  expect(purposeColorOf("Production", 3)).toBe("var(--purpose-production)");
  expect(purposeColorOf("AI instructions", 3)).toBe(kindColors.ai);
  expect(purposeColorOf("Migrations", 3)).toBe(customPurposeColors[0]);
  expect(purposeColorOf("Stories", 3)).toBe(customPurposeColors[1]);
});
