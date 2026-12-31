# Dashboard and share cards

- Start with [Reviewing a dashboard change](CONTRIBUTING.md#reviewing-a-dashboard-change).
- `ui/src/surfaces.js` draws artwork for both the dashboard and exported cards. Keep one drawing per theme. Check both at their own aspect ratios in light and dark mode before changing a shared motif.
- Share cards inherit the dashboard filters. Keep the activity years in `src/core/share-years.mjs` separate from the exact date line in `ui/src/share-card.js`.
- Use `docs/previews/` for local design comparisons. Keep unselected experiments out of the app bundle.
