import { expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Html, HtmlServer } from "effect/ui/html";

import { Markdown } from "./markdown.ts";

const Note = Html.component({
  name: "Note",
  props: Schema.Struct({ source: Schema.String }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.div.children(Markdown(h, h.props.source)),
});

/** The note's HTML without its classes, its wrapper and the server's markers. */
const htmlOf = (source: string) =>
  HtmlServer.renderToHtml(Note, { source }).pipe(
    Effect.map(({ html }) =>
      html
        .replaceAll(/<!--.*?-->| class="[^"]*"/g, "")
        .replace(/^<div>(.*)<\/div>$/, "$1"),
    ),
  );

it.effect.each([
  {
    name: "splits paragraphs at blank lines and joins the lines of one",
    source: "One\nparagraph.\n \t\nAnother.\n",
    html: "<p>One paragraph.</p><p>Another.</p>",
  },
  {
    name: "renders every inline mark",
    source: "a `b` **c** *d* _e_ f",
    html: "<p>a <code>b</code> <strong>c</strong> <em>d</em> <em>e</em> f</p>",
  },
  {
    name: "leaves marks inside code alone",
    source: "`**a** _b_`",
    html: "<p><code>**a** _b_</code></p>",
  },
  {
    name: "opens links in a new tab",
    source: "See [the docs](https://example.com/a_b_c).",
    html: '<p>See <a href="https://example.com/a_b_c" target="_blank" rel="noreferrer">the docs</a>.</p>',
  },
  {
    name: "renders a block of dashes as a list",
    source: "Intro:\n\n- one\n- **two**",
    html: "<p>Intro:</p><ul><li>one</li><li><strong>two</strong></li></ul>",
  },
  {
    name: "keeps a block with any other line a paragraph",
    source: "Intro:\n- one",
    html: "<p>Intro: - one</p>",
  },
  {
    name: "escapes HTML instead of injecting it",
    source: "<b>a</b>",
    html: "<p>&lt;b&gt;a&lt;/b&gt;</p>",
  },
  { name: "renders nothing for a blank note", source: " \n\n ", html: "" },
])("$name", ({ source, html }) =>
  Effect.gen(function* () {
    expect(yield* htmlOf(source)).toBe(html);
  }),
);
