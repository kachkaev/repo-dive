import { Flag } from "effect/cli";

/**
 * The builds of the dashboard there are to serve or export. Both read the
 * same dashboard.json: `effect` is the dashboard itself, built with Effect UI
 * in dashboard-effect-ui/, and `react` the React dashboard it was ported
 * from, which lives in dashboard-react/ and stays as a fallback.
 */
const dashboardUiOptions = ["effect", "react"] as const;

export type DashboardUi = (typeof dashboardUiOptions)[number];

/**
 * The `--ui` flag, shared by every command that serves or exports the
 * dashboard. The help lists the choices itself, so the description doesn't.
 */
export const dashboardUiFlag = Flag.Literals("ui", dashboardUiOptions).pipe(
  Flag.withDefault("effect"),
  Flag.withDescription(
    "Which dashboard to use; react is the previous dashboard, kept as a fallback (default: effect)",
  ),
);
