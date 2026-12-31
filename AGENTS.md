# Dashboard and share cards

- Start with [Reviewing a dashboard change](CONTRIBUTING.md#reviewing-a-dashboard-change).
- `ui/src/surfaces.js` draws artwork for both the dashboard and exported cards. Keep one drawing per theme. Check both at their own aspect ratios in light and dark mode before changing a shared motif.
- Share cards inherit dashboard filters. Only Year expands the activity years to calendar years for totals, dates and separate Monday-first grids. See `src/core/share-years.mjs` and `getYearData` in `ui/src/app.js`. Never write that range back to dashboard preferences.
- Check the computed styles in the built UI. `ui/build.mjs` loads `ui/src/styles.css`, then `daily.css` and `dashboard.css`. The last file overrides the glass and spacing for several controls.
- Custom uses one automatic gradient on the dashboard and share cards. Keep the artwork picker for presets only. At 740 and 1040 by 420, check the inner Appearance panel for clipped swatches.
- Keep signature colors in `resolveInk` in `src/core/signature-ink.mjs`. Check swatches and exported ink in both modes. Ink Reset only affects the active theme and scheme. Appearance Reset must preserve all signature settings.
- Use `docs/previews/` for local design comparisons. Keep unselected experiments out of the app bundle.

# Release checks

- Follow [Before publishing](CONTRIBUTING.md#before-publishing). If the Windows host changes, compare a clean build with the package allowlist and `test/package.mjs`. Old builds can leave a second WebView2 loader in `dist/windows/`.
