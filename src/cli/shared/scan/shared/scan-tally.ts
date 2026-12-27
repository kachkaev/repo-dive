/** How the collector runs of a scan, or of a part of it, went. */
export type ScanTally = {
  readonly run: number;
  readonly skipped: number;
  /** Failed runs are recorded here instead of aborting the whole scan. */
  readonly failures: readonly string[];
};

export const sumTallies = (tallies: readonly ScanTally[]): ScanTally => ({
  run: tallies.reduce((total, tally) => total + tally.run, 0),
  skipped: tallies.reduce((total, tally) => total + tally.skipped, 0),
  failures: tallies.flatMap((tally) => tally.failures),
});
