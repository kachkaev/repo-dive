import { expect, test } from "@effect/vitest";

import { parseYamlDocuments } from "./parse-yaml-documents.ts";

/** Longer than the 1024 characters past which the writers use explicit keys. */
const peers = Array.from(
  { length: 60 },
  (_, index) => `(@scope/peer-number-${index}@${index}.0.0)`,
).join("");

test("parseYamlDocuments reads every document of a stream", () => {
  expect(parseYamlDocuments("a: 1\n---\nb: {c: 2}\n")).toStrictEqual([
    { a: 1 },
    { b: { c: 2 } },
  ]);
});

test("parseYamlDocuments reads explicit keys as pnpm writes them in snapshots", () => {
  // An empty mapping, a block mapping that starts on the `:` line, and two
  // explicit keys in a row.
  const documents = parseYamlDocuments(
    [
      "lockfileVersion: '9.0'",
      "",
      "snapshots:",
      "",
      `  ? '@scope/b@1.0.0${peers}'`,
      "  : {}",
      "",
      `  ? a@1.0.0${peers}`,
      "  : dependencies:",
      "      b: 1.0.0",
      "    optionalDependencies:",
      "      c: 1.0.0",
      "",
      "  c@1.0.0: {}",
      "",
    ].join("\n"),
  );

  expect(documents).toStrictEqual([
    {
      lockfileVersion: "9.0",
      snapshots: {
        [`@scope/b@1.0.0${peers}`]: {},
        [`a@1.0.0${peers}`]: {
          dependencies: { b: "1.0.0" },
          optionalDependencies: { c: "1.0.0" },
        },
        "c@1.0.0": {},
      },
    },
  ]);
});

test("parseYamlDocuments reads explicit keys as Yarn writes them", () => {
  // A mapping below a bare `:`, and a scalar after it.
  const documents = parseYamlDocuments(
    [
      "__metadata:",
      "  version: 8",
      "",
      `? "a@npm:1.0.0${peers}"`,
      ":",
      "  version: 1.0.0",
      "  dependencies:",
      `    ? "b${peers}"`,
      '    : "npm:^2.0.0"',
      "",
    ].join("\r\n"),
  );

  expect(documents).toStrictEqual([
    {
      __metadata: { version: 8 },
      [`a@npm:1.0.0${peers}`]: {
        version: "1.0.0",
        dependencies: { [`b${peers}`]: "npm:^2.0.0" },
      },
    },
  ]);
});

test("parseYamlDocuments gives up on a file it cannot read", () => {
  expect(parseYamlDocuments("a: 1\n=======\nb: 2\n")).toBeUndefined();
  expect(parseYamlDocuments("? a\n: 1\n=======\n? b\n: 2\n")).toBeUndefined();
});
