import { assertType, expectTypeOf, test } from "@effect/vitest";

import type { DashboardData as EffectUiDashboardData } from "../../../../dashboard/src/data.ts";
import type { DashboardData as ReactDashboardData } from "../../../../dashboard-react/src/data.ts";
import type { buildDashboardData } from "./build-dashboard-data.ts";

/** What `JSON.parse(JSON.stringify(value))` makes of a `Value`. */
type Serialized<Value> =
  Value extends ReadonlyArray<infer Item>
    ? Array<Serialized<Item>>
    : Value extends object
      ? {
          -readonly [
            Key in keyof Value as undefined extends Value[Key] ? never : Key
          ]: Serialized<Value[Key]>;
        } & {
          // An `undefined` value drops out together with its key.
          -readonly [
            Key in keyof Value as undefined extends Value[Key] ? Key : never
          ]?: Serialized<Exclude<Value[Key], undefined>>;
        }
      : Value;

type BuiltDashboardData = Serialized<ReturnType<typeof buildDashboardData>>;

/**
 * Every field in `Value`, as in `"repo.name"` or, through an array,
 * `"commits.sha"`. Records keyed by any string have no fields to name.
 */
type FieldPath<Value> =
  Value extends ReadonlyArray<infer Item>
    ? FieldPath<Item>
    : Value extends object
      ? string extends keyof Value
        ? never
        : {
            [Key in Extract<keyof Value, string>]-?:
              Key | `${Key}.${FieldPath<Exclude<Value[Key], undefined>>}`;
          }[Extract<keyof Value, string>]
      : never;

/** Fields the dashboards declare that `buildDashboardData` need not mention. */
type KnownUnwrittenField =
  // Read from dashboard.json files of older versions only.
  | `contributors.${"commits" | "added" | "deleted"}`
  | `contributors.${"assisted" | "assistedBy"}${"" | `.${"human" | "bot" | "ai"}`}`
  // Written, but the builder types linters as plain strings.
  | `topRules.byLinter.${"eslint" | "oxlint"}`;

/**
 * `Data`, impossible to satisfy when it declares a field that the CLI does not
 * write. Assignability alone would miss that for the optional fields, which
 * are most of the newer ones: `dashboard.json` of an older version lacks them.
 */
type ReadableBy<Data> =
  Exclude<
    FieldPath<Data>,
    FieldPath<BuiltDashboardData> | KnownUnwrittenField
  > extends infer Unwritten
    ? [Unwritten] extends [never]
      ? Data
      : { fieldsTheCliDoesNotWrite: Unwritten }
    : never;

// Checked by `pnpm lint:tsc`: `assertType` does nothing at run time.
const assertReadable = (data: BuiltDashboardData): void => {
  assertType<ReadableBy<EffectUiDashboardData>>(data);
  assertType<ReadableBy<ReactDashboardData>>(data);
};

test("each dashboard's DashboardData matches what the CLI writes", () => {
  expectTypeOf(assertReadable).toBeFunction();
});
