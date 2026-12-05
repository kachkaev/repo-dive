import { Schema } from "effect";

/**
 * Any JSON text, decoded to the value it holds. Effect has the same schema as
 * `Schema.UnknownFromJsonString`, but marks it internal.
 */
export const UnknownFromJson = Schema.fromJsonString(Schema.Unknown);
