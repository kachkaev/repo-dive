import { Option, Schema } from "effect";

import { UnknownFromJson } from "./unknown-from-json.ts";

const decodeOption = Schema.decodeUnknownOption(UnknownFromJson);

/**
 * The value JSON text holds, or `undefined` for text that does not parse: a
 * truncated catalog file reads as missing rather than failing the run.
 */
export const parseJsonOrUndefined = (text: string): unknown =>
  Option.getOrUndefined(decodeOption(text));
