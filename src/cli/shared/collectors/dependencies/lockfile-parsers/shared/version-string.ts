/** A lockfile's version, which formats write as a number or a string; "" if absent. */
export const versionString = (value: unknown): string =>
  typeof value === "number" || typeof value === "string" ? String(value) : "";
