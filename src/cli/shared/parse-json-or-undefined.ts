/**
 * Parses JSON, or answers `undefined` for text that does not parse: a
 * truncated catalog file reads as missing rather than failing the run.
 */
export const parseJsonOrUndefined = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};
