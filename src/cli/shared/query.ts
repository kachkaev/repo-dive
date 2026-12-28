import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Effect, type FileSystem, Schema } from "effect";

import { causeMessage } from "./cause-message.ts";
import { pathExists } from "./path-exists.ts";

/**
 * Failure of a metrics-cube query. It crosses the MCP serialization boundary
 * (see `../mcp-command/build-mcp-layer.ts`).
 */
export class QueryError extends Schema.TaggedError<QueryError>()("QueryError", {
  reason: Schema.String,
}) {
  override get message(): string {
    return this.reason;
  }
}

export type QueryResult = {
  readonly columns: readonly string[];
  readonly rows: ReadonlyArray<Record<string, unknown>>;
  readonly truncated: boolean;
};

const metricsCubePath = (catalogPath: string): string =>
  path.join(catalogPath, "index", "metrics.sqlite");

/**
 * Runs one read-only SQL statement against the repository's metrics cube.
 * The database is opened read-only, and only SELECT-shaped statements are
 * accepted, so the cube can never be mutated through this path.
 */
const executeQuery = (
  catalogPath: string,
  sql: string,
  maxRows = 1000,
): QueryResult => {
  if (!/^\s*(?:select|with|explain)\b/i.test(sql)) {
    throw new Error(
      "Only read-only queries are supported (SELECT, WITH or EXPLAIN).",
    );
  }

  const db = new DatabaseSync(metricsCubePath(catalogPath), { readOnly: true });
  try {
    const allRows = db.prepare(sql).all();
    const truncated = allRows.length > maxRows;
    const rows = allRows
      .slice(0, maxRows)
      .map((row) => Object.fromEntries(Object.entries(row)));
    const firstRow = rows[0];
    return {
      columns: firstRow ? Object.keys(firstRow) : [],
      rows,
      truncated,
    };
  } finally {
    db.close();
  }
};

/** {@link executeQuery} lifted into Effect with a typed failure. */
export const query = Effect.fnUntraced(function* (
  catalogPath: string,
  sql: string,
  maxRows?: number,
): Effect.fn.Return<QueryResult, QueryError, FileSystem.FileSystem> {
  const dbPath = metricsCubePath(catalogPath);
  if (!(yield* pathExists(dbPath))) {
    return yield* new QueryError({
      reason: `No metrics cube at ${dbPath} — run \`repo-dive scan\` and \`repo-dive index\` first.`,
    });
  }
  return yield* Effect.try({
    try: () => executeQuery(catalogPath, sql, maxRows),
    catch: (cause) => new QueryError({ reason: causeMessage(cause) }),
  });
});
