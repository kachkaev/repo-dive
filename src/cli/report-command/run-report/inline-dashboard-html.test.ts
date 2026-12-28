import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { inlineDashboardHtml } from "./inline-dashboard-html.ts";

const scriptTag =
  '<script type="module" crossorigin src="./assets/index.js"></script>';
const styleTag =
  '<link rel="stylesheet" crossorigin href="./assets/index.css">';

const inlineWith = ({
  indexHtml,
  css = "",
  js = "",
  dataJson = "{}",
}: {
  readonly indexHtml: string;
  readonly css?: string;
  readonly js?: string;
  readonly dataJson?: string;
}) =>
  Effect.suspend(() => {
    const assetsDir = mkdtempSync(path.join(os.tmpdir(), "repo-dive-inline-"));
    mkdirSync(path.join(assetsDir, "assets"));
    writeFileSync(path.join(assetsDir, "assets", "index.css"), css);
    writeFileSync(path.join(assetsDir, "assets", "index.js"), js);
    return inlineDashboardHtml({ assetsDir, indexHtml, dataJson }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          rmSync(assetsDir, { recursive: true, force: true });
        }),
      ),
    );
  }).pipe(Effect.provide(NodeServices.layer));

it.effect("puts the styles, the data and the script inline, in place", () =>
  Effect.gen(function* () {
    const html = yield* inlineWith({
      indexHtml: `<head>${scriptTag}${styleTag}</head><body></body>`,
      css: "a { color: red }",
      js: "start()",
      dataJson: '{"a":1}',
    });

    expect(html).toBe(
      '<head><script>window.__REPO_DIVE_DATA__ = {"a":1};</script>' +
        '<script type="module">start()</script>' +
        "<style>a { color: red }</style></head><body></body>",
    );
  }),
);

it.effect("keeps closing tags and $-sequences from breaking the page", () =>
  Effect.gen(function* () {
    const html = yield* inlineWith({
      indexHtml: `${styleTag}${scriptTag}`,
      css: 'a::after { content: "$&" }',
      js: 'const tag = "</script>"; const pattern = "$&$1";',
      dataJson: '{"subject":"</script><b>$&</b>"}',
    });

    expect(html).toBe(
      '<style>a::after { content: "$&" }</style>' +
        String.raw`<script>window.__REPO_DIVE_DATA__ = {"subject":"<\/script><b>$&<\/b>"};</script>` +
        String.raw`<script type="module">const tag = "<\/script>"; const pattern = "$&$1";</script>`,
    );
  }),
);

it.effect("does not take text in a stylesheet for the page's script", () =>
  Effect.gen(function* () {
    const css = '/* <script type="module" src="./other.js"></script> */';
    const html = yield* inlineWith({
      indexHtml: `${styleTag}${scriptTag}`,
      css,
    });

    expect(html).toContain(`<style>${css}</style>`);
  }),
);

it.effect.each([
  { scriptCount: 0, indexHtml: styleTag },
  { scriptCount: 2, indexHtml: `${scriptTag}${scriptTag}` },
])(
  "fails on a page with $scriptCount module scripts",
  ({ scriptCount, indexHtml }) =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(inlineWith({ indexHtml }));

      expect(error).toMatchObject({
        _tag: "UnexpectedScriptCountError",
        scriptCount,
      });
      expect(error.message).toContain(
        `index.html, found ${String(scriptCount)} — run \`pnpm build\` again.`,
      );
    }),
);
