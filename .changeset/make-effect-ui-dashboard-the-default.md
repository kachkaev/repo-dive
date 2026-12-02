---
"repo-dive": minor
---

Make the Effect UI dashboard the default.
`repo-dive`, `repo-dive dashboard` and `repo-dive report` now serve and export the dashboard built with [Effect UI](https://ui.effect.website/), which replicates the React one.
The React dashboard stays as a fallback: pass `--ui react`, or `ui: react` to the GitHub Action, whose `ui` input now defaults to whatever the installed version does.
A workflow that pins the action to a ref from before this release and sets `ui: react` needs to move the ref to `@main` or `@v0.22.0` to keep React.
