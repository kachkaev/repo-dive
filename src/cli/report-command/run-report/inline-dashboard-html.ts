import path from "node:path";

import { Effect, FileSystem, type PlatformError, Schema } from "effect";

/** Without exactly one entry script there is no one place to put the data. */
class UnexpectedScriptCountError extends Schema.TaggedError<UnexpectedScriptCountError>()(
  "UnexpectedScriptCountError",
  {
    assetsDir: Schema.String,
    scriptCount: Schema.Int,
  },
) {
  override get message(): string {
    return `Expected one module script in ${path.join(this.assetsDir, "index.html")}, found ${this.scriptCount} — run \`pnpm build\` again.`;
  }
}

/**
 * Turns the `index.html` of a dashboard build into a self-contained page: its
 * stylesheets, its script and the repository's dashboard data go inline.
 */
export const inlineDashboardHtml = Effect.fn("inlineDashboardHtml")(function* ({
  assetsDir,
  indexHtml,
  dataJson,
}: {
  /** The build's folder, which the page's asset links are relative to. */
  readonly assetsDir: string;
  readonly indexHtml: string;
  readonly dataJson: string;
}): Effect.fn.Return<
  string,
  UnexpectedScriptCountError | PlatformError.PlatformError,
  FileSystem.FileSystem
> {
  const fs = yield* FileSystem.FileSystem;

  // Counted before anything goes inline, so that text in an asset cannot match.
  const scriptMatches = indexHtml
    .matchAll(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g)
    .toArray();
  const [scriptMatch] = scriptMatches;
  if (scriptMatch === undefined || scriptMatches.length > 1) {
    return yield* new UnexpectedScriptCountError({
      assetsDir,
      scriptCount: scriptMatches.length,
    });
  }

  let html = indexHtml;

  // Replacer functions keep "$"-sequences in the assets and the data literal.
  const styleMatches = indexHtml.matchAll(
    /<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g,
  );
  for (const match of styleMatches) {
    const css = yield* fs.readFileString(path.join(assetsDir, match[1] ?? ""));
    html = html.replace(match[0], () => `<style>${css}</style>`);
  }

  // "</script>" inside the JSON payload would terminate the inline tag.
  const safeData = dataJson.replaceAll("</", String.raw`<\/`);
  const js = yield* fs.readFileString(
    path.join(assetsDir, scriptMatch[1] ?? ""),
  );
  const safeJs = js.replaceAll("</script", String.raw`<\/script`);
  return html.replace(
    scriptMatch[0],
    () =>
      `<script>window.__REPO_DIVE_DATA__ = ${safeData};</script><script type="module">${safeJs}</script>`,
  );
});
