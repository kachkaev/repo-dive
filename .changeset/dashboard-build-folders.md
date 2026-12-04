---
"repo-dive": patch
---

Ship the default Effect UI dashboard's build in `dist/dashboard/` and the React fallback's in `dist/dashboard-react/`.
They used to be in `dist/dashboard-effect-ui/` and `dist/dashboard/` respectively, so `dist/dashboard/` now holds the Effect UI build rather than the React one.
This matters only if you copy a build out of the package by hand, for example onto static hosting next to a `dashboard.json`: take the React one from `dist/dashboard-react/`.
