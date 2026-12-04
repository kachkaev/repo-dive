import { Predicate } from "effect";

/**
 * The message of the error an error wraps. Schema errors keep that `cause` as
 * `unknown` (`Schema.Defect()`), so it may not be an `Error`.
 */
export const causeMessage = (cause: unknown): string =>
  Predicate.isError(cause) ? cause.message : String(cause);
