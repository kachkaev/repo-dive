import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "src/**/*.test.ts",
      "dashboard-react/src/**/*.test.ts",
      "dashboard/src/**/*.test.ts",
      "tests/**/*.test.ts",
    ],
    // The CLI end-to-end tests spawn real git repositories and subprocesses,
    // which comfortably outlast Vitest's 5s default.
    testTimeout: 60_000,
    // Only those tests use `test.concurrent`, and nearly all of them run one CLI
    // process at a time. The limit is per file, so 4 files make for about 8 at most,
    // and fewer where there are fewer CPU cores to run the files on.
    maxConcurrency: 2,
  },
});
