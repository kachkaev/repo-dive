import { Predicate } from "effect";

/** How many entries a JSON or YAML object holds; zero for anything else. */
export const countKeys = (value: unknown): number =>
  Predicate.isObject(value) ? Object.keys(value).length : 0;
