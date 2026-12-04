---
"repo-dive": patch
---

Ship the default Effect UI dashboard's build in `dist/dashboard/` and the React fallback's in `dist/dashboard-react/`.
Both used to live elsewhere in the package (`dist/dashboard-effect-ui/` and `dist/dashboard/`), which matters only if you copy a build out of the package by hand, for example onto static hosting next to a `dashboard.json`.
