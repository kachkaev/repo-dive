import { expect, test } from "@effect/vitest";

import { parseJsonOrUndefined } from "./parse-json-or-undefined.ts";

test("parseJsonOrUndefined reads JSON values, null included", () => {
  expect(parseJsonOrUndefined('{"a":[1,2]}')).toStrictEqual({ a: [1, 2] });
  expect(parseJsonOrUndefined("null")).toBeNull();
});

test("parseJsonOrUndefined answers undefined for truncated text", () => {
  expect(parseJsonOrUndefined('{"a":[1,')).toBeUndefined();
  expect(parseJsonOrUndefined("")).toBeUndefined();
});
