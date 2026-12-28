/** A commit for the calendar's tests, written at noon on `date` (`YYYY-MM-DD`). */
export const commitOn = (
  date: string,
  kind: "human" | "ai" | "bot" = "human",
  ai = false,
) => ({ date: `${date}T12:00:00+02:00`, kind, ai });
