import type { KnipConfig } from "knip";

export default {
  entry: ["src/config.ts"],
  // Example configs are copied into the analyzed clone by the examples
  // workflow rather than imported from anywhere in this repo.
  ignore: ["examples/*/repo-dive.config.ts"],
  // The tsconfig plugin name of Effect's language service, which
  // `@effect/tsgo` provides rather than a package of that name.
  ignoreDependencies: ["@effect/language-service"],
} satisfies KnipConfig;
