---
name: editing-effect-code
description: 'Effect v4 conventions for this repo''s CLI code: start from the version-matched agent guide Effect ships in node_modules/effect/AGENTS.md, then apply this repo''s rules and deliberate departures from it — errors as Schema.TaggedError with the message computed in a getter, layers provided only at the entrypoint, Result for fallible sync parsers, no shared mutation under concurrency, Clock/DateTime for time, FileSystem for files, exit-code-aware child processes, CLI flag quirks. Use when writing or reviewing any code that imports from "effect".'
license: MIT
metadata:
  author: kachkaev
  version: "1.0.0"
---

# Editing Effect code

The rules below are for the CLI in [`src/`](../../../src) — layers provided only at the entrypoint, the child-process helpers and the rest.
The Effect UI dashboard in [`dashboard/`](../../../dashboard) follows "Building user interfaces with `effect/ui`" in `node_modules/effect/AGENTS.md`, with the guides it links to in `node_modules/effect/ai-docs/src/90_ui/`, and [its own README](../../../dashboard/README.md) instead: there, each component provides its own Layers with `Component.provide`.

## Start from Effect's own guide

Effect ships agent documentation inside its npm package, matching the installed version exactly.
Read it before writing Effect code — most online docs and LLM training data describe v3 or the v4 betas, whose names kept changing until the stable release:

- [`node_modules/effect/AGENTS.md`](../../../node_modules/effect/AGENTS.md) is the official guide: `Effect.gen` and `Effect.fn`, `Schema`, services and layers, errors, resources, streams, testing, child processes, CLI and AI modules.
  Read the sections relevant to the task.
  `@effect/platform-node` and `@effect/vitest` ship identical copies, so one read covers all three packages.
- `node_modules/effect/ai-docs/src/` holds the runnable examples that `AGENTS.md` links to with `./ai-docs/...` paths.
  The closest to this repo are `60_child-process`, `70_cli`, `71_ai/20_tools.ts` (`Tool` and `Toolkit`, which the MCP server builds on) and `09_testing`.
- `node_modules/effect/src/` is the source with JSDoc — check an API there instead of recalling it.

`node_modules` is gitignored, so default searches skip it: pass these paths explicitly.
For what the package does not ship (`MIGRATION.md`, `packages/effect/SCHEMA.md`, tests), use a clone of [Effect-TS/effect](https://github.com/Effect-TS/effect) checked out at the installed version's tag, e.g. `effect@4.0.0` — `AGENTS.md` links `SCHEMA.md` on `main`, which may be ahead.
Effect's [LLM guide](https://effect.website/blog/the-one-weird-git-trick-that-makes-coding-agents-more-effect-ive) vendors that repository with `git subtree`; this repo doesn't, because the installed package is pinned to our version while a subtree tracks `main`.

Follow `AGENTS.md` unless this skill says otherwise.
Write functions that return an effect with `Effect.fn("name")` where a span helps (command handlers, I/O-level helpers such as `runGit`) and `Effect.fnUntraced` on per-commit or per-file hot paths (collectors, lockfile parsers), and use `Predicate` guards such as `Predicate.isObject` instead of local helpers.

## Effect's diagnostics

`pnpm lint:tsc` type-checks with `effect-tsgo tsc` from [`@effect/tsgo`](https://github.com/Effect-TS/tsgo), which adds Effect's language service to TypeScript 7.
Run that script rather than `pnpm exec tsc`: plain `tsc` ignores the plugin and reports none of Effect's diagnostics.
They cover what `AGENTS.md` asks for and more: floating effects, a missing `return yield*` before an effect that never succeeds, an untyped `Error` or `unknown` in the error channel, a function returning `Effect.gen` instead of using `Effect.fn` and so on.
[`tsconfig.effect.json`](../../../tsconfig.effect.json), which the CLI's and the dashboard's tsconfig extend, configures them.
Like Effect's own repository, it makes `effectFnOpportunity` an error, turns the unstable-API warnings off (`effect/cli`, `effect/ui` and the platform services are all unstable) and leaves suggestions out of the check.
Unlike it, `globalErrorInEffectFailure` stays on, `preferSchemaTaggedError` warns (see [Errors](#errors)), `asyncFunction` warns in the CLI's own code (see [Files](#files)) and warnings fail the check, as ESLint's do here.
It also turns on, as guardrails, the Effect-native rules the code already follows: inside an effect, the clock, randomness, `process.env` and `console` go through Effect (`globalDateInEffect` and its siblings) and promises are not raced or fanned out by hand; anywhere, no `console`, `crypto.randomUUID`, throwing `Schema.decode*Sync` or `instanceof` on schemas, and errors are tagged (`extendsNativeError`); `globalTimersInEffect` and `globalFetchInEffect` apply to the CLI's own code.
The rest of the Effect-native rules (`globalDate`, `globalJson`, `nodeBuiltinImport`, …) stay off, as upstream ships them: they would flag pure date maths and plain JSON handling, `node:path` and `node:crypto`, which have no synchronous Effect counterparts, and `node:http`, whose `createServer` is what `NodeHttpServer` takes to build the dashboard server (the rule would point at `HttpClient` there).

Fix what it reports.
Where a rule misreads deliberate code, disable it for that line with a reason:

```ts
// Forked on purpose: …
// @effect-diagnostics-next-line floatingEffect:off
```

## Where this repo departs from `AGENTS.md`

These are deliberate — don't "fix" them:

- **No `Context.Service` of our own yet.**
  Shared logic is plain functions that declare platform services in `R` (see below); add a service when a dependency needs a swappable implementation, not to wrap every module.
- **The `Collector` plugin contract keeps `Error` in its error channel**: collectors produce heterogeneous failures, and tagged errors still flow through it.
- **Tests assert with vitest's `expect`**, not the `assert` that Effect's own tests and examples use; `@effect/vitest` re-exports both, and the suite is written with `expect`.
- **Lenient hand-rolled JSON guards** in collectors' `normalize` and the lockfile parsers are intentional (hot path, "skip on mismatch" semantics) — don't rewrite them with Schema, though building them from `Predicate` helpers is fine.

## Errors

Define errors with `Schema.TaggedError`, as `AGENTS.md` does (`preferSchemaTaggedError` flags `Data.TaggedError`), and compute the human message in a getter rather than storing it in a `message` field:

```ts
class GitCommandError extends Schema.TaggedError<GitCommandError>()(
  "GitCommandError",
  {
    args: Schema.Array(Schema.String),
    exitCode: Schema.Int,
    stderr: Schema.String,
  },
) {
  override get message(): string {
    return `${this.args.join(" ")} exited with code ${this.exitCode}`;
  }
}
```

- **Keep typed unions in the error channel.**
  Never collapse to `Error` via `mapError(toError)`-style helpers; a union like `GitCommandError | PlatformError.PlatformError` still extends `Error`, so wider annotations downstream keep compiling.
- **Match on `_tag`, not `instanceof`** — `Effect.catchIf((e) => e._tag === "..." && ..., ...)` for conditional recovery (non-matches re-fail with the original cause preserved).
- **Wrap, don't stringify.**
  When wrapping a child error, carry it in `cause: Schema.Defect()` (typed `unknown`) and compute the display string in `get message()`, reading it with [`causeMessage`](../../../src/cli/shared/cause-message.ts) — never bake `error.message` into a new error's string.
- **Make no field narrower than the values passed to it.**
  The constructor validates its fields and throws on a mismatch (`Schema.Int` rejects `1.5` and `NaN`), so an unpredictable value goes in `Schema.Defect()` or `Schema.Unknown`.
- **Don't name a field `name`**: it shadows the error's own `name`, so logs show the field instead of the error type.
- `Effect.try` / `Effect.tryPromise`: use the single-argument form (failures become tagged `Cause.UnknownError`) when the failure has no domain meaning; use `{ try, catch: (cause) => new SomeTaggedError({ cause }) }` when it does.
  No `toError` helpers.
- A missing binary spawns as `PlatformError` with `reason._tag === "NotFound"` — match that, not `message.includes("ENOENT")`.
- Only `export` an error class if another module actually references it (knip enforces this).

## Services and layers

`Effect.provide(NodeServices.layer)` happens **exactly once**, in [`cli.ts`](../../../src/cli.ts).
Everything else declares its requirements in `R` and lets them flow:

```ts
export const runGit = Effect.fn("runGit")(function* (
  args: readonly string[],
): Effect.fn.Return<
  string,
  CommandError,
  ChildProcessSpawner.ChildProcessSpawner
> {
  // ...
});
```

Never `Effect.provide(...)` inside a shared helper — it builds fresh services per call and hides the dependency.
Tests provide the layer at the edge instead: `.pipe(Effect.provide(NodeServices.layer))`.
A command that runs a server builds that server's own layers, since they are that command's alone (the dashboard's depend on its port): the dashboard provides `NodeHttpServer` and the MCP server `NodeStdio`.

## CLI entrypoint

`Command.run(...) → Effect.provide(NodeServices.layer) → NodeRuntime.runMain` — no catch-all.
The framework owns `--help` (exit 0) and Ctrl+C in prompts (`Terminal.QuitError` → clean interrupt, exit code 130); let `QuitError` propagate out of `Prompt.run`.
For friendly one-line domain errors on stderr, [`cli.ts`](../../../src/cli.ts) catches non-`CliError` failures, prints `error.message`, and re-fails with a marker error carrying `[Runtime.errorReported] = false` so `runMain` keeps the exit code without double-logging.
Reuse that mechanism; don't add new catches or touch `process.exitCode`.

## Flags

The v4 parser negates boolean flags automatically (`--no-x`).
An omitted boolean flag is a parse error ("Missing required flag") rather than `false`, so every `Flag.Boolean` needs `Flag.withDefault(false)` — or `Flag.withDefault(true)` for a default-true flag (`--no-x` still parses to `false`):

```ts
force: Flag.Boolean("force").pipe(Flag.withDefault(false), ...),
open: Flag.Boolean("open").pipe(Flag.withDefault(true), ...),
```

Never name a flag `no-something`.

## Fallible sync functions

Return `Result`, not `X | Error` unions checked with `instanceof`:

```ts
const parse = (input: string): Result.Result<Policy, InvalidPolicyError> =>
  ok ? Result.succeed(policy) : Result.fail(new InvalidPolicyError({ input }));

// In an Effect: const policy = yield* Effect.fromResult(parse(input));
```

## Concurrency and state

Never mutate captured variables from inside `Effect.map`/`Effect.tap` callbacks running under `Effect.forEach(..., { concurrency: n })`.

- **Collect results instead**: `Effect.forEach` without `discard` returns results **in input order** even under concurrency — no push-into-array, no re-sorting.
- Cross-fiber counters (e.g. progress logging) use `Ref`: `const n = yield* Ref.updateAndGet(ref, (c) => c + 1)`.
- Local `let`/`push` inside a single sequential `Effect.gen` or `Effect.fn` body is fine — the rule is about state shared across fibers.

## Time

No `Date.now()` or `new Date()` inside effects (`globalDateInEffect` reports them; pure date maths outside effects may use `Date`):

- Measure durations with `Effect.timed` → `[Duration, A]`, then `Duration.toMillis`.
- Read the clock with `yield* Clock.currentTimeMillis`.
- Timestamps: `const now = yield* DateTime.now;` then `DateTime.formatIso(now)`.

## Files

The CLI reads and writes files through `FileSystem` from `effect`, which `NodeServices.layer` provides with the rest, and declares `FileSystem.FileSystem` in `R`.
Its failures are a typed `PlatformError` that names the reason and the path (`NotFound: FileSystem.readFile (…)`), where a promise wrapped in `Effect.tryPromise` fails with an untyped `UnknownError`.

- Treat a missing file with `Effect.catchReason("PlatformError", "NotFound", …)`, not an `ENOENT` check.
- ESLint keeps `node:fs` out of `src/` outside tests.
  The blob cache ([`blob-cache.ts`](../../../src/cli/shared/blob-cache.ts)) disables the rule with a reason: it is synchronous like `node:sqlite` beneath it; tests keep `node:fs` for fixtures.
- Check for a file with [`pathExists`](../../../src/cli/shared/path-exists.ts), which answers `false` where `existsSync` would; `fs.exists` fails when a path runs through a file or permission is denied.
- Parse JSON text with `Schema` ([`UnknownFromJson`](../../../src/cli/shared/unknown-from-json.ts) when nothing more is known about it, since Effect keeps its own copy internal), not `JSON.parse` in `Effect.try`.
- `node:path` stays: Effect's `Path` is a service, so pure helpers that join paths would have to become effects to use it.
- Compose effects rather than `async` functions (`asyncFunction` warns in `src/` outside tests); an unavoidable promise, such as a dynamic `import()`, goes in `Effect.tryPromise`.
- Code that Node calls outside any fiber runs its effect through `yield* FiberSet.makeRuntime()` from the surrounding scoped effect, so those fibers are interrupted when it ends.
  Handle the whole cause (`Effect.matchCause`), since nothing else observes a defect there.

## Resources and processes

- Acquire/release with `Effect.acquireRelease` inside `Effect.scoped` — see [`with-temporary-worktree.ts`](../../../src/cli/shared/scan/with-temporary-worktree.ts).
- Run git and other commands through `runGit` / `runCommandBytes` in [`git.ts`](../../../src/cli/shared/git.ts), which fail with `GitCommandError` on unexpected exit codes.
  The `ChildProcessSpawner` helpers in Effect's example (`spawner.string`, `spawner.lines`) never fail on a non-zero exit, so they would silently swallow a failed `git` call.
- When spawning by hand, wrap the `ChildProcess.make` handle in `Effect.scoped` and drain stdout/stderr/exitCode concurrently with `Effect.all({...}, { concurrency: "unbounded" })` to avoid pipe deadlock; decode a byte stream with `stream.pipe(Stream.decodeText(), Stream.mkString)`.
- Serve HTTP with `HttpRouter` and `HttpStaticServer` from `effect/http` on `NodeHttpServer`, as [`dashboard-server.ts`](../../../src/cli/shared/dashboard-server.ts) does, not with a hand-written `node:http` handler: the server runs each request in a fiber of its own and closes with the surrounding scope.
  The dashboard sets `disablePreemptiveShutdown`, so Ctrl+C does not wait up to 20 seconds for responses in flight.
- `Console.log`/`Console.error` are correct for user-facing CLI output (upstream's own CLI does the same); `Effect.log*` is for leveled diagnostics.

## Tests

- Import the test API from `@effect/vitest`, which re-exports vitest; only `vi` comes from `vitest`, because vitest hoists `vi.mock` calls only for that import. ESLint enforces both.
- Effectful tests use `it.effect` (see `ai-docs/src/09_testing`), with platform services via `Effect.provide(NodeServices.layer)`, cleanup via `Effect.ensuring(Effect.sync(() => ...))` and expected failures via `Effect.flip`.
- Pure-function tests stay plain `it(...)` or `test(...)` — don't wrap what has no effects.
