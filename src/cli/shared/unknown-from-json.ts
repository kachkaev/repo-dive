import { Option, Schema } from "effect";

/** Any JSON text, decoded to the value it holds. */
export const UnknownFromJson = Schema.fromJsonString(Schema.Unknown);

const decodeOption = Schema.decodeUnknownOption(UnknownFromJson);

/**
 * The value JSON text holds, or `undefined` for text that does not parse: a
 * truncated catalog file reads as missing rather than failing the run.
 */
export const parseJsonOrUndefined = (text: string): unknown =>
  Option.getOrUndefined(decodeOption(text));
