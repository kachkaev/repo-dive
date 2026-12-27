import { expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Html, HtmlServer } from "effect/ui/html";
import { Story } from "effect/ui/testing";

import {
  ReportSections,
  ReportSectionsMessage,
  reportSectionsOf,
} from "./report-sections.ts";
import { dashboardDataOf } from "./shared/dashboard-data-fixture.ts";

const data = dashboardDataOf();

const date = "2026-01-10T12:00:00+00:00";

it("lists the sections the data has something for, in reading order", () => {
  expect(reportSectionsOf(data, 8).map((section) => section.id)).toStrictEqual([
    "commit-calendar",
    "commits-per-month",
    "churn-per-month",
    "contributors",
  ]);
  // Built once per data and cap, as the view and the subscriptions both ask.
  expect(reportSectionsOf(data, 8)).toBe(reportSectionsOf(data, 8));
});

/** Every section has something to show and a note of its own. */
const annotatedData = dashboardDataOf({
  config: {
    contributors: { maxInCharts: 8 },
    charts: {
      weekStartsOn: "monday",
      annotations: {
        "lines-of-code": "lines note",
        "number-of-files": "files note",
        "commit-calendar": "calendar note",
        "commits-per-month": "commits note",
        "churn-per-month": "churn note",
        "direct-dependencies": "direct note",
        dependencies: "dependencies note",
        "loose-ends": "loose ends note",
        "most-suppressed-eslint-rules": "rules note",
        contributors: "contributors note",
      },
    },
  },
  languages: [{ sha: "abc", date, byLanguage: { TypeScript: 10 } }],
  fileTypes: [
    {
      sha: "abc",
      date,
      totalFiles: 1,
      totalBytes: 100,
      byLanguage: { TypeScript: 1 },
    },
  ],
  directives: [
    {
      sha: "abc",
      date,
      eslintNextLine: 1,
      eslintLine: 0,
      eslintBlocks: 0,
      blockCoveredLines: 0,
      tsIgnore: 0,
      tsExpectError: 0,
      tsNocheck: 0,
      todos: 0,
    },
  ],
  topRules: [{ rule: "no-console", count: 1 }],
  dependencies: [
    {
      sha: "abc",
      date,
      resolved: 12,
      directProd: 3,
      directDev: 0,
      directOptional: 0,
      byPackageManager: { pnpm: 12 },
    },
  ],
});

it("shows a section's note under its heading while the section waits", () => {
  const { "number-of-files": filesNote, ...expectedNotes } =
    annotatedData.config?.charts?.annotations ?? {};
  expect(filesNote).toBeDefined();
  // Number of files waits behind ghost bars, without a heading.
  expect(
    Object.fromEntries(
      reportSectionsOf(annotatedData, 8)
        .filter((section) => section.skeleton !== undefined)
        .map((section) => [section.id, section.skeleton?.annotation]),
    ),
  ).toStrictEqual(expectedNotes);
});

const AllSections = Html.component({
  name: "AllSections",
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div(
      reportSectionsOf(annotatedData, 8).map((section) =>
        section.view(h, section.id),
      ),
    ),
});

it.effect("keeps every section's note once the section is drawn", () =>
  Effect.gen(function* () {
    const { failures, html } = yield* HtmlServer.renderToHtml(AllSections, {});
    expect(failures).toStrictEqual([]);
    const notes = Object.values(
      annotatedData.config?.charts?.annotations ?? {},
    );
    expect(notes).toHaveLength(10);
    expect(notes.filter((note) => !html.includes(`>${note}<`))).toStrictEqual(
      [],
    );
  }),
);

it.effect(
  "reveals one section per frame tick, and stops ticking once all are shown",
  () =>
    Effect.gen(function* () {
      const s = yield* Story.make(ReportSections, {
        data,
        maxContributorsInCharts: 8,
      });
      expect(s.model.revealed).toBe(0);

      // Nothing runs in a story: each tick is delivered as the frameTicks
      // Subscription would, which fails once it is no longer active.
      const sectionCount = reportSectionsOf(data, 8).length;
      for (let tick = 1; tick <= sectionCount; tick += 1) {
        s.subscription("frameTicks", ReportSectionsMessage.TickedFrame());
        expect(s.model.revealed).toBe(tick);
      }
      expect(s.subscriptions).toStrictEqual([]);
    }),
);
