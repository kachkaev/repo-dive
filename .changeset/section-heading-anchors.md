---
"repo-dive": patch
---

Link to dashboard sections with anchors on their headings.
Hovering a heading shows a `#` in the margin (always visible on touch screens) that links to it, e.g. `…/#commits-per-month`, using the chart ids that `charts.annotations` takes.
Opening such a link scrolls to the section once it renders, leaving the end of the previous section in view, and in-page jumps scroll smoothly unless reduced motion is on.
