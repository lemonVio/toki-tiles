# Contributing to toki-tiles

Thank you for helping make `toki-tiles` support more local AI tools while keeping it read-only with respect to source logs and free of production npm dependencies.

## Core Principles

1. **Strictly local & read-only**: Keep dashboard traffic on loopback, never modify client files or databases, and never read credentials (`auth*`, `*.key`, `*.pem`, API keys).
2. **Zero runtime dependencies**: Everything in `src/` and `bin/` must run on built-in Node.js >= 24 APIs (`node:fs`, `node:sqlite`, `node:zlib`, `node:http`).
3. **Accurate token breakdown**: Separate `input`, `cache`, and `output` tokens cleanly without double-counting vendor fields where `input_tokens` already includes cached tokens.

## Adding a New AI Tool Adapter

1. Create `src/adapters/<tool>.mjs` exporting `collect<Tool>({ cache, recentCutoffMs, overrides })`:
   - Prefix your keys in `cache.files` (e.g. `<tool>:<filePath>`) and prune stale entries.
   - Use `recordEventToBuckets(daily, recentEvents, recentCutoffMs, ms, model, inTok, crTok, outTok)` from `src/core/utils.mjs`.
   - Return `{ entries, cacheDirty, detected, warnings }`. Use source IDs in `detected` even if a recognized database is empty. Warnings use the form `source:issue` and must omit file paths and message content.
   - Each entry carries `key`, `source`, `sessionId`, `rootId`, `title`, `daily`, `hourly` and `recentEvents`. Use `noSessions` for exports without session identities. Separate inferred dates from recorded dates and omit inferred hours.
2. Register the adapter in `src/adapters/index.mjs` and add metadata to `SOURCE_META` in `src/core/utils.mjs`.
3. Add localized labels in `locales/en.json` and `locales/zh-CN.json`.
4. Add fixture-based unit tests in `test/unit.test.mjs`.

## Reviewing a dashboard change

Start with the question someone can answer after the change. Explain why the chosen layout or interaction makes that answer easier to find. Compare before and after with the same data, theme and window size.

- Keep the heatmap in focus. Use glass to outline a standalone card or floating menu. In an expanded window, let spacing group related content on a continuous background.
- Use separate labels for independent statistics. The busiest weekday compares average tokens per active day. Peak hour sums timestamped usage across all days. Together they cannot identify a particular weekday at a particular hour.
- Check zeros, missing timestamps, estimates, ties and tiny shares. Keep a locator separate from the measured length of a bar.
- Check light and dark themes, keyboard focus, reduced motion, long labels and narrow windows. Switch tools and open day details while watching the position of the grid and number baselines.
- Distinguish offline studies from the app build. Verify the change in the surface that will ship.

## Development Commands

```bash
npm ci             # install locked development dependencies
npm run build      # bundle ui/src/* -> dist/app.html
npm run build:icon # regenerate multi-size assets/icon.ico
npm run build:windows # build the optional WinForms host using .NET SDK on Windows
npm test           # run adapter and engine tests
npm run test:package # build, pack and test an offline installation
node test/browser.mjs # optional, needs Playwright and Edge or TEST_BROWSER=chrome
```

## Before publishing

Use a clean checkout. Run the tests above and build the optional Windows host before packing if the release includes it. Run `npm pack` and inspect the archive file list. The prepack step builds the UI and collects the installed license texts in `dist/THIRD_PARTY_NOTICES.txt`. Keep these notices with the UI. Use synthetic records for screenshots. Never attach a local profile, trace cache, session logs, signature files or raw JSON output to a release or bug report.

## Data flow

The desktop and MCP servers use one `createTilesService` per server. A worker reads logs and SQLite files, updates the disk cache and returns a snapshot. Overlapping refreshes share a single scan. Filters reuse a snapshot for up to a minute and can use the previous same-day snapshot while an update runs. An import invalidates both the snapshot and any unfinished read. The service retains at most six query results per snapshot. Treat returned objects as immutable.

The command line uses the same reader and aggregation code directly. The aggregator sends each normalized daily bucket to the heatmap and the insights counters in one pass. Keep model classification and tool identity separate. Test changes with fixed timestamps and compare cold reads, cache hits, appended events and replacements.
