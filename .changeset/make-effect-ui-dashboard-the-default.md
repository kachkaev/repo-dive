---
"repo-dive": minor
---

Make the Effect UI dashboard the default.
`repo-dive`, `repo-dive dashboard` and `repo-dive report` now serve and export the dashboard built with [Effect UI](https://ui.effect.website/), which replicates the React one.
The React dashboard stays as a fallback: pass `--ui react`, or `ui: react` to the GitHub Action, whose `ui` input now defaults to whatever the installed version does.
