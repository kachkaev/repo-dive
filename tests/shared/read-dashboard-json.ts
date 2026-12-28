import { readFileSync } from "node:fs";
import path from "node:path";

/** What `index` wrote for the dashboard, for `src/shared/json.ts` to pick from. */
export function readDashboardJson(repoPath: string): unknown {
  return JSON.parse(
    readFileSync(
      path.join(repoPath, ".repo-dive", "index", "dashboard.json"),
      "utf8",
    ),
  );
}
