import { DatabaseSync } from "node:sqlite";

import type { CommitFacts } from "./commit-facts.ts";

/**
 * Writes every fact into a new SQLite database at `dbPath`, which must not
 * exist yet, and returns how many there were.
 */
export const writeCube = (
  dbPath: string,
  commits: readonly CommitFacts[],
): number => {
  const db = new DatabaseSync(dbPath);
  try {
    db.exec("PRAGMA journal_mode = WAL");
    db.exec(`
      CREATE TABLE commits (
        sha TEXT PRIMARY KEY,
        authored_at TEXT NOT NULL,
        committed_at TEXT NOT NULL,
        author_email TEXT NOT NULL,
        author_name TEXT NOT NULL
      );
      CREATE TABLE facts (
        id INTEGER PRIMARY KEY,
        commit_sha TEXT NOT NULL REFERENCES commits (sha),
        collector TEXT NOT NULL,
        metric TEXT NOT NULL,
        value REAL NOT NULL,
        categories TEXT NOT NULL DEFAULT '{}'
      );
      CREATE INDEX facts_by_metric ON facts (metric, commit_sha);
      CREATE INDEX facts_by_collector ON facts (collector);
    `);

    const insertCommit = db.prepare(
      "INSERT INTO commits (sha, authored_at, committed_at, author_email, author_name) VALUES (?, ?, ?, ?, ?)",
    );
    const insertFact = db.prepare(
      "INSERT INTO facts (commit_sha, collector, metric, value, categories) VALUES (?, ?, ?, ?, ?)",
    );

    let factCount = 0;
    db.exec("BEGIN");
    for (const commit of commits) {
      insertCommit.run(
        commit.sha,
        commit.authoredAt,
        commit.committedAt,
        commit.authorEmail,
        commit.authorName,
      );
      for (const [collector, facts] of commit.factsByCollector) {
        for (const fact of facts) {
          insertFact.run(
            commit.sha,
            collector,
            fact.metric,
            fact.value,
            JSON.stringify(fact.categories ?? {}),
          );
          factCount += 1;
        }
      }
    }
    db.exec("COMMIT");
    return factCount;
  } finally {
    db.close();
  }
};
