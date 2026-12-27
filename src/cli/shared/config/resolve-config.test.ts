import os from "node:os";
import path from "node:path";

import { expect, test } from "@effect/vitest";

import {
  defaultCatalogDirName,
  defaultMaxInCharts,
  defaultWeekStartsOn,
  resolveConfig,
} from "./resolve-config.ts";

/**
 * Only the `catalog` cases care where the repository sits — the root is there
 * to anchor `catalog.dir`. A fixed fake one keeps every other assertion short.
 */
const fakeRepoRoot = path.join(os.tmpdir(), "repo-dive-fake-repo");
const resolveInRepo = (raw: unknown) => resolveConfig(raw, fakeRepoRoot);

test("resolveConfig defaults with no contributor config", () => {
  const resolved = resolveInRepo({});
  expect(resolved.maxInCharts).toBe(defaultMaxInCharts);
  const contributor = resolved.resolveContributor("carol@example.com", "Carol");
  expect(contributor.label).toBe("carol");
  expect(contributor.canonicalEmail).toBe("carol@example.com");
  expect(contributor.displayName).toBeUndefined();
  expect(contributor.url).toBeUndefined();
  expect(contributor.kind).toBe("human");
});

test("resolveConfig folds aliases into the first (canonical) entry", () => {
  const resolved = resolveInRepo({
    contributors: {
      aliases: [
        [
          "alice@work.example",
          "alice@personal.example",
          "12345+alice@users.noreply.github.com",
        ],
      ],
    },
  });
  expect(
    resolved.resolveContributor("alice@personal.example").canonicalEmail,
  ).toBe("alice@work.example");
  expect(
    resolved.resolveContributor("12345+alice@users.noreply.github.com")
      .canonicalEmail,
  ).toBe("alice@work.example");
  // Canonical stays itself.
  expect(resolved.resolveContributor("alice@work.example").canonicalEmail).toBe(
    "alice@work.example",
  );
  // So every spelling of her also labels the same, off the canonical address.
  expect(resolved.resolveContributor("alice@personal.example").label).toBe(
    "alice",
  );
});

test("resolveConfig matches aliases case-insensitively", () => {
  const resolved = resolveInRepo({
    contributors: {
      aliases: [["Alice@Work.Example", "alice@personal.example"]],
    },
  });
  expect(
    resolved.resolveContributor("ALICE@personal.EXAMPLE").canonicalEmail,
  ).toBe("Alice@Work.Example");
});

test("resolveContributor labels a contributor without naming their address", () => {
  const resolved = resolveInRepo({});
  // Nothing here says what Carol is called, so the label stops one step short
  // of her address — a published chart has no reason to spell one out.
  expect(resolved.resolveContributor("carol@example.com").label).toBe("carol");
  // An identity that is not an address (a bare `Co-authored-by: Some Name`,
  // which keys off the name) has no username to take, and stands as it is.
  expect(resolved.resolveContributor("Some Name").label).toBe("Some Name");
});

test("resolveConfig still prettifies a canonical noreply address", () => {
  const resolved = resolveInRepo({});
  expect(
    resolved.resolveContributor("12345+bob@users.noreply.github.com").label,
  ).toBe("bob");
});

test("resolveConfig applies displayName, url and kind from a rich alias group", () => {
  const resolved = resolveInRepo({
    contributors: {
      aliases: [
        {
          emails: ["alice@work.example", "alice@personal.example"],
          displayName: "Alice",
          url: "https://github.com/alice",
          kind: "ai",
        },
      ],
    },
  });
  const contributor = resolved.resolveContributor("alice@personal.example");
  expect(contributor.label).toBe("Alice");
  expect(contributor.displayName).toBe("Alice");
  expect(contributor.url).toBe("https://github.com/alice");
  expect(contributor.kind).toBe("ai");
  // The email column still shows the (prettified) canonical email.
  expect(contributor.canonicalEmail).toBe("alice@work.example");
});

test("resolveConfig matches an alias by its prettified noreply handle", () => {
  // Config lists the handle a user sees in the report; the raw commit email is
  // the full GitHub noreply address.
  const resolved = resolveInRepo({
    contributors: {
      aliases: [{ emails: ["ziggy"], displayName: "Ziggy" }],
    },
  });
  const contributor = resolved.resolveContributor(
    "98765+ziggy@users.noreply.github.com",
  );
  expect(contributor.label).toBe("Ziggy");
  expect(contributor.displayName).toBe("Ziggy");
});

test("resolveContributor normalizes a bot's auto-derived label", () => {
  const resolved = resolveInRepo({});
  const contributor = resolved.resolveContributor(
    "29139614+renovate[bot]@users.noreply.github.com",
    "renovate[bot]",
  );
  expect(contributor.label).toBe("Renovate");
  expect(contributor.kind).toBe("bot");
});

test("resolveConfig derives kind when the config omits it", () => {
  const resolved = resolveInRepo({
    contributors: {
      aliases: [{ emails: ["Copilot"], displayName: "Copilot" }],
    },
  });
  const contributor = resolved.resolveContributor(
    "198982749+Copilot@users.noreply.github.com",
    "Copilot",
  );
  expect(contributor.kind).toBe("ai");
});

test("resolveConfig rejects malformed config", () => {
  expect(() => resolveInRepo({ contributors: "nope" })).toThrow(
    /`contributors` must be an object/,
  );
  expect(() => resolveInRepo({ contributors: { aliases: "nope" } })).toThrow(
    /`contributors.aliases` must be an array/,
  );
  expect(() => resolveInRepo({ contributors: { aliases: [[]] } })).toThrow(
    /must be a non-empty array/,
  );
  expect(() => resolveInRepo({ contributors: { aliases: [[""]] } })).toThrow(
    /must be a non-empty string/,
  );
  expect(() =>
    resolveInRepo({
      contributors: { aliases: [{ emails: ["a@x"], kind: "robot" }] },
    }),
  ).toThrow(/must be one of "human", "bot" or "ai"/);
  expect(() => resolveInRepo({ contributors: { maxInCharts: 0 } })).toThrow(
    /must be an integer between 1 and 100/,
  );
  expect(() => resolveInRepo({ contributors: { maxInCharts: 3.5 } })).toThrow(
    /must be an integer between 1 and 100/,
  );
});

test("resolveContributor says whether an alias group listed the identity", () => {
  const resolved = resolveInRepo({
    contributors: { aliases: [["alice@work.example", "alice"]] },
  });
  expect(
    resolved.resolveContributor("12345+alice@users.noreply.github.com").aliased,
  ).toBe(true);
  expect(resolved.resolveContributor("carol@example.com").aliased).toBe(false);
});

test("resolveConfig defaults charts.weekStartsOn to monday", () => {
  expect(resolveInRepo({}).weekStartsOn).toBe(defaultWeekStartsOn);
  expect(resolveInRepo({ charts: {} }).weekStartsOn).toBe("monday");
});

test("resolveConfig accepts charts.weekStartsOn", () => {
  expect(
    resolveInRepo({ charts: { weekStartsOn: "sunday" } }).weekStartsOn,
  ).toBe("sunday");
  expect(
    resolveInRepo({ charts: { weekStartsOn: "monday" } }).weekStartsOn,
  ).toBe("monday");
});

test("resolveConfig rejects invalid charts config", () => {
  expect(() => resolveInRepo({ charts: [] })).toThrow(
    /`charts` must be an object/,
  );
  expect(() => resolveInRepo({ charts: { weekStartsOn: "saturday" } })).toThrow(
    /`charts.weekStartsOn` must be "monday" or "sunday"/,
  );
});

test("resolveConfig accepts charts.annotations and trims them", () => {
  expect(resolveInRepo({}).chartAnnotations).toStrictEqual({});
  expect(resolveInRepo({ charts: {} }).chartAnnotations).toStrictEqual({});
  expect(
    resolveInRepo({
      charts: {
        annotations: {
          "lines-of-code": "  A note with a [link](https://example.com).  ",
          "commit-calendar": "Another note.",
        },
      },
    }).chartAnnotations,
  ).toStrictEqual({
    "lines-of-code": "A note with a [link](https://example.com).",
    "commit-calendar": "Another note.",
  });
});

test("resolveConfig rejects invalid charts.annotations", () => {
  expect(() => resolveInRepo({ charts: { annotations: [] } })).toThrow(
    /`charts.annotations` must be an object/,
  );
  expect(() =>
    resolveInRepo({ charts: { annotations: { "no-such-chart": "Note." } } }),
  ).toThrow(/unknown chart id "no-such-chart"; known ids: lines-of-code/);
  expect(() =>
    resolveInRepo({ charts: { annotations: { "loose-ends": " ".repeat(3) } } }),
  ).toThrow(/`charts.annotations.loose-ends` must be a non-empty string/);
  expect(() =>
    resolveInRepo({ charts: { annotations: { dependencies: 42 } } }),
  ).toThrow(/`charts.annotations.dependencies` must be a non-empty string/);
});

test("resolveConfig rejects an email shared across alias groups", () => {
  expect(() =>
    resolveInRepo({
      contributors: {
        aliases: [
          ["alice@work.example", "shared@example.com"],
          ["bob@work.example", "shared@example.com"],
        ],
      },
    }),
  ).toThrow(/appears in more than one alias group/);
});

test("resolveConfig puts the catalog inside the repo by default", () => {
  const resolved = resolveInRepo({});
  expect(resolved.catalogPath).toBe(
    path.join(fakeRepoRoot, defaultCatalogDirName),
  );
  expect(resolved.catalogRelativePath).toBe(defaultCatalogDirName);
  expect(resolved.checkIgnoreFiles).toBe(true);
});

test("resolveConfig resolves a relative catalog.dir against the repo root", () => {
  const resolved = resolveInRepo({ catalog: { dir: "tmp/dive-cache" } });
  expect(resolved.catalogPath).toBe(
    path.join(fakeRepoRoot, "tmp", "dive-cache"),
  );
  // Posix-shaped, because that is what ignore files speak.
  expect(resolved.catalogRelativePath).toBe("tmp/dive-cache");
});

test("resolveConfig reports a catalog outside the repo as having no relative path", () => {
  const outside = resolveInRepo({ catalog: { dir: "../shared-catalog" } });
  expect(outside.catalogRelativePath).toBeUndefined();

  const absolute = resolveInRepo({
    catalog: { dir: path.join(os.tmpdir(), "elsewhere") },
  });
  expect(absolute.catalogPath).toBe(path.join(os.tmpdir(), "elsewhere"));
  expect(absolute.catalogRelativePath).toBeUndefined();
});

test("resolveConfig accepts catalog.checkIgnoreFiles", () => {
  expect(
    resolveInRepo({ catalog: { checkIgnoreFiles: false } }).checkIgnoreFiles,
  ).toBe(false);
});

test("resolveConfig rejects invalid catalog config", () => {
  expect(() => resolveInRepo({ catalog: "nope" })).toThrow(
    /`catalog` must be an object/,
  );
  expect(() => resolveInRepo({ catalog: { dir: "  " } })).toThrow(
    /`catalog.dir` must be a non-empty string/,
  );
  // Both of these would put `gc` in charge of deleting the repository itself.
  expect(() => resolveInRepo({ catalog: { dir: "." } })).toThrow(
    /must not be the repository root/,
  );
  expect(() => resolveInRepo({ catalog: { dir: fakeRepoRoot } })).toThrow(
    /must not be the repository root/,
  );
  expect(() => resolveInRepo({ catalog: { dir: ".git/dive" } })).toThrow(
    /must not be inside `.git`/,
  );
  expect(() => resolveInRepo({ catalog: { checkIgnoreFiles: "yes" } })).toThrow(
    /`catalog.checkIgnoreFiles` must be a boolean/,
  );
});

test("resolveConfig classifies files by built-in rules out of the box", () => {
  const { classify } = resolveInRepo({}).filePurposes;
  expect(classify("src/app.ts")).toStrictEqual({
    label: "Production",
    source: true,
  });
  expect(classify("yarn.lock").label).toBe("Generated & vendored");
});

test("filePurposes rules run before the built-in ones", () => {
  const { classify } = resolveInRepo({
    filePurposes: {
      rules: [
        { paths: ["utils/**"], purpose: "tooling" },
        {
          paths: ["**/*.proto"],
          purpose: { type: "custom", name: "Schemas", source: true },
        },
        { paths: ["utils/late.ts"], purpose: "docs" },
      ],
    },
  }).filePurposes;
  expect(classify("utils/check.py").label).toBe("Tooling");
  // First match wins, among rules too.
  expect(classify("utils/late.ts").label).toBe("Tooling");
  expect(classify("api/a.proto")).toStrictEqual({
    label: "Schemas",
    source: true,
  });
  expect(classify("src/app.ts").label).toBe("Production");
});

test("filePurposes.skipBuiltInRules leaves the rest in Other", () => {
  const { classify } = resolveInRepo({
    filePurposes: {
      skipBuiltInRules: true,
      rules: [{ paths: ["lib/**"], purpose: "production" }],
    },
  }).filePurposes;
  expect(classify("lib/a.c").label).toBe("Production");
  expect(classify("src/app.ts")).toStrictEqual({
    label: "Other",
    source: false,
  });
});

test("filePurposes lists custom purposes among their own side", () => {
  const labels = resolveInRepo({
    filePurposes: {
      rules: [
        {
          paths: ["raw/**"],
          purpose: { type: "custom", name: "Raw data", source: false },
        },
        {
          paths: ["api/**"],
          purpose: { type: "custom", name: "Schemas", source: true },
        },
      ],
    },
  }).filePurposes.all.map((purpose) => purpose.label);
  expect(labels).toStrictEqual([
    "Production",
    "Tests",
    "Docs",
    "Examples",
    "Tooling",
    "AI instructions",
    "Schemas",
    "Test data",
    "Assets",
    "Generated & vendored",
    "Raw data",
    "Other",
  ]);
});

const rulesKeyOf = (filePurposes: unknown) =>
  resolveInRepo({ filePurposes }).filePurposes.rulesKey;

test("filePurposes rulesKey follows the rules, not their presence alone", () => {
  expect(rulesKeyOf(undefined)).toBe(rulesKeyOf({ rules: [] }));
  expect(rulesKeyOf({ skipBuiltInRules: true })).not.toBe(rulesKeyOf({}));
  expect(
    rulesKeyOf({ rules: [{ paths: ["a/**"], purpose: "tests" }] }),
  ).not.toBe(rulesKeyOf({}));
});

test.each([
  [{ filePurposes: [] }, "`filePurposes` must be an object"],
  [{ filePurposes: { skipBuiltInRules: "yes" } }, "must be a boolean"],
  [{ filePurposes: { rules: {} } }, "must be an array"],
  [{ filePurposes: { rules: ["a"] } }, "must be an object"],
  [
    { filePurposes: { rules: [{ paths: [], purpose: "tests" }] } },
    "non-empty array of globs",
  ],
  [
    {
      filePurposes: {
        rules: [{ paths: ["src/**", "!src/gen/**"], purpose: "tests" }],
      },
    },
    "cannot negate a glob",
  ],
  [
    { filePurposes: { rules: [{ paths: ["a"], purpose: "test" }] } },
    '"production"',
  ],
  [
    {
      filePurposes: {
        rules: [{ paths: ["a"], purpose: { type: "custom", source: true } }],
      },
    },
    ".name` must be a non-empty string",
  ],
  [
    {
      filePurposes: {
        rules: [{ paths: ["a"], purpose: { type: "custom", name: "X" } }],
      },
    },
    ".source` must be a boolean",
  ],
  [
    {
      filePurposes: {
        rules: [
          {
            paths: ["a"],
            purpose: { type: "custom", name: "other", source: false },
          },
        ],
      },
    },
    "is taken by a built-in purpose",
  ],
  [
    {
      filePurposes: {
        rules: [
          {
            paths: ["a"],
            purpose: { type: "custom", name: "X", source: true },
          },
          {
            paths: ["b"],
            purpose: { type: "custom", name: "X", source: false },
          },
        ],
      },
    },
    "one `source` value across all rules",
  ],
])("resolveConfig rejects malformed filePurposes: %j", (raw, message) => {
  expect(() => resolveInRepo(raw)).toThrow(message);
});

/** One problem per validation step, in the order the steps run. */
const problemsInOrder: ReadonlyArray<{
  readonly section: string;
  readonly key: string;
  readonly value: unknown;
  readonly message: string;
}> = [
  {
    section: "contributors",
    key: "aliases",
    value: "nope",
    message: "`contributors.aliases` must be an array.",
  },
  {
    section: "contributors",
    key: "maxInCharts",
    value: 0,
    message: "`contributors.maxInCharts` must be an integer between 1 and 100.",
  },
  {
    section: "charts",
    key: "weekStartsOn",
    value: "friday",
    message: '`charts.weekStartsOn` must be "monday" or "sunday".',
  },
  {
    section: "charts",
    key: "annotations",
    value: [],
    message: "`charts.annotations` must be an object.",
  },
  {
    section: "catalog",
    key: "dir",
    value: "",
    message: "`catalog.dir` must be a non-empty string.",
  },
  {
    section: "filePurposes",
    key: "skipBuiltInRules",
    value: "yes",
    message: "`filePurposes.skipBuiltInRules` must be a boolean.",
  },
  {
    section: "filePurposes",
    key: "rules",
    value: {},
    message: "`filePurposes.rules` must be an array.",
  },
  {
    section: "catalog",
    key: "checkIgnoreFiles",
    value: "yes",
    message: "`catalog.checkIgnoreFiles` must be a boolean.",
  },
];

test.each(problemsInOrder.map((problem, index) => ({ ...problem, index })))(
  "resolveConfig reports a bad $section.$key ahead of the problems after it",
  ({ index, message }) => {
    const raw: Record<string, Record<string, unknown>> = {};
    for (const { section, key, value } of problemsInOrder.slice(index)) {
      raw[section] = { ...raw[section], [key]: value };
    }
    expect(() => resolveInRepo(raw)).toThrow(
      new Error(`Invalid repo-dive config: ${message}`),
    );
  },
);

test("resolveConfig reports a malformed section only once its turn comes", () => {
  const malformed = {
    contributors: 1,
    charts: 1,
    catalog: 1,
    filePurposes: 1,
  };
  for (const [raw, section] of [
    [malformed, "contributors"],
    [{ ...malformed, contributors: {} }, "charts"],
    [{ ...malformed, contributors: {}, charts: {} }, "catalog"],
    [{ filePurposes: 1, catalog: { checkIgnoreFiles: 1 } }, "filePurposes"],
  ] as const) {
    expect(() => resolveInRepo(raw)).toThrow(
      new Error(`Invalid repo-dive config: \`${section}\` must be an object.`),
    );
  }
});
