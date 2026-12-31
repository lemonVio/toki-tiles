# toki-tiles

[中文文档](README_zh.md)

**toki-tiles** reads local AI session records to render a token heatmap, usage insights and a PNG share card. It reads source files without changing them. The desktop UI connects to Node.js over loopback. Neither the CLI nor the dashboard requires vendor credentials or calls vendor APIs.

## Highlights

- Windows prefers a centered WebView2 window with a draggable title bar, an isolated profile and browser extensions disabled. On supported WebView2 versions, the title bar shares the page theme. High contrast uses the native caption. Chromium app mode and the default browser remain available as fallbacks.
- Use the button beside Minimize to open Mini. Drag the figures or date range to move the card. Hover over a tile for daily usage. Use the sliders at the top right to change either figure or hide the secondary one. Choose Done to save or press Escape to cancel. Outside the editor, Escape or the expand arrow returns to the dashboard.
- Hover over a model family to preview its models. Click to filter. Click Peak Day to select that date, or a weekly bar to open its busiest day. Use arrow keys to move between days. The +N badge opens all models for the selected day.
- Open Insights to show the five highlights above the chart and the detail groups below it. The three customizable statistics beside Insights stay visible when collapsed.
- Hover over metrics for 320 ms to preview details. Move away to dismiss. Click Installed Skills to search local skills by name or source. The year menu appears once prior years are available.
- The dashboard uses English. Choose light or dark mode and one of five presets, Glacier / GitHub / Amber / Violet / Sakura. Custom remembers your last color pair. Customize the background and accent with the hue ring, saturation/value square or HEX field.

Click Peak Day, Longest Streak or Current Streak to highlight matching dates. Click again or press Escape to clear. Hover over Sessions · Active Days to compare monthly counts. Sharing keeps the dashboard date range and filters. Choose Classic, Year, Calendar or Orbit. On Year, Calendar and Orbit cards the heading shows the years with activity for the current filter. The date line shows the full selected period. Use Data to pick highlights and Style to adjust the background. Under Text, choose Signature file to preview a transparent PNG or SVG before applying it. Select Ink to set a solid color or choose both ends of a gradient. Soft fade also lowers the opacity at the end. Solid white on light cards and solid black on dark cards automatically use the foreground color.

Installed Skills counts distinct directory names containing SKILL.md in supported local roots, Antigravity plugin folders, the latest local builds of Codex plugins explicitly enabled in config.toml, and skill directories of registered Antigravity projects under your home. It includes local files even when disabled. Search by name or source. Filtering in the desktop UI reuses a scan for up to 60 seconds. A page reload starts a new scan.

Day details show the two busiest sessions by token count in the active model filter. Names come from local indexes, databases or summaries. Some tools fall back to an excerpt of the first user message, then a short session ID. Share cards omit these names.

## Reading the totals

Vendor rankings use model names and token volume for the selected period, tool and model family. The vendor may differ from the app, gateway, or billing provider. Unrecognized models remain in the denominator. Daily averages use active days. Today, week and month follow the local calendar independently of the selected chart year. The tool menu shows all-time totals.

Codex merges logs by thread before computing deltas. A falling counter starts a new segment only when the new cumulative total equals the last request usage. For threads without usable rollouts, database totals are assigned by daily turn counts or the last update date. Total Tokens lists these estimates separately. Peak-hour and cache-share calculations omit these historical estimates. Cached input includes recorded cache reads and writes.

Successful scans retain measured Codex usage in `codex-history.v1.*.json` under the data directory (default `~/.toki-tiles`), scoped to each source directory and time zone. These files contain hashed thread IDs, dates, models and counts only. Counts survive deletion of the original logs. Complete logs take precedence. Shorter logs retain previously measured days. Legacy multi-directory archives are read only with their original set of directories. For missing logs, only database usage above the saved total is estimated. No hourly details or unseen dates can be recovered from these files. Set `TOKI_TILES_CODEX_HISTORY=0` to disable reads and writes. To clear retained counts, close the app and delete these history files.

Coverage depends on client versions, retention, permissions and model aliases. Some read errors appear as source warnings. An empty view can also mean there are no readable local records. Native Claude logs take priority over imports of the same session. Downloads and usage snapshots are outside the scan.

Paths default to the current user's home. Overrides include CODEX_HOME, CLAUDE_CONFIG_DIR, XDG_CONFIG_HOME, XDG_DATA_HOME and ANTIGRAVITY_APP_DATA_DIR. Preferences and the trace cache live under ~/.toki-tiles by default. The cache can include session titles. WebView2 tries the webview folder there, then .toki-webview in a writable checkout. Share a source archive or npm package without local caches or profiles.

## Supported Local Sources

| Tool | Local Data Path | Notes |
| :--- | :--- | :--- |
| Antigravity | `~/.gemini/{antigravity,antigravity-cli,antigravity-ide}/brain` | Reads local transcripts and uses one copy for mirrored session IDs. |
| **OpenAI Codex** (Desktop & CLI) | `~/.codex*` | Combines multi-profile `sessions/*.jsonl` monotonic deltas with the latest numbered state_N.sqlite history fallback (deduplicated) |
| **Grok** (Desktop & CLI) | `~/.grok/sessions/*/*/usage.json` | Reads structured per-turn token usage & `summary.json` titles |
| **DSH** (DeepSeek Harness Desktop & CLI) | `~/.dsh/sessions/*/*/session*.jsonl.zstd` | Multi-frame Zstandard decompression via Node 24 built-in `zlib`; picks highest schema version per folder |
| Claude Code | `~/.claude/projects` + Desktop `.claude/projects` | Counts local assistant usage once per session and request. Desktop sandbox tested with fixtures. |
| **MiMoCode / OpenCode** | `~/.local/share/{mimocode,opencode}/*.db` | Read-only SQLite parsing via built-in `node:sqlite`, automatically excluding re-attributed CC imports |
| **Gemini CLI** | `~/.gemini/tmp/*/chats/session-*.json[l]` | Reads Gemini messages with reported token usage. Header-only sessions are ignored. |
| Kimi CLI (off by default) | `~/.kimi-code/sessions/*/*/agents/*/wire.jsonl`, `~/.kimi/sessions/*/*/wire.jsonl` | Experimental. Reads Kimi Code usage.record and legacy StatusUpdate. Excludes client estimates. |
| **ZCode** (off by default) | `~/.zcode/cli/db/db.sqlite` | Reads model_usage once per request ID. A zero-token attempt adds no activity. |
| **Qwen Code** | `~/.qwen/projects/*/chats/` | Reads chats and archives. Adds only missing tokens from matching runs in ~/.qwen/usage_record.jsonl, attributed to the run end date. |
| VS Code Chat | `Code/User/workspaceStorage/*/chatSessions/*.{json,jsonl}` | Only saved prompt and completion counts per request. Intermediate calls may be missing. |
| **Copilot CLI** | `~/.copilot/session-state/*/events.jsonl` | Experimental session.shutdown model summaries. Usage is assigned to the shutdown day. |
| CSV / TSV | `imports/csv/*.csv`, `imports/cursor/*.csv` | Data sources → Import CSV. Preview before saving. Existing Cursor imports remain readable. |
| **Pi** | `~/.pi/agent/sessions/*/*.jsonl` | Experimental assistant message usage. |
| OpenClaw (off by default) | `~/.openclaw/agents/*/agent/openclaw-agent.sqlite` | Experimental JSON and Zstandard transcript events. Legacy sessions/*.jsonl only when the database is absent. |

Configure local paths in `~/.toki-tiles/sources.json`. See [path and import reference](docs/coverage.md). The `claude-code` key accepts project directories, `claude-desktop` accepts app data directories, and `dsh` accepts a sessions directory.

**All Tools → Data sources** shows all-date coverage, read errors and estimated date assignments. **Recorded days only** temporarily excludes usage assigned by turn counts, thread update times or session shutdown times. Codex sessions can share turn IDs. Overlap is flagged without assuming the corresponding token counts are duplicates.

Sources identify the application. Model families identify the model named in each usage record. A Kimi model used through OpenCode counts toward both the OpenCode source and the Kimi family, once in the overall total. Model aliases and missing identifiers can fall into Other. See [the model registry](src/core/families.mjs). Visible idle windows refresh approximately once per minute using file metadata and cached records.

## Quick Start

Requires **Node.js >= 24.0.0** (for built-in `node:sqlite` and `zlib.zstdDecompressSync`). No production npm dependencies. The optional native host uses .NET Framework 4.8 and the WebView2 Runtime.

```bash
# Render 52-week colored heatmap directly in your terminal
node bin/toki-tiles.mjs

# Open the interactive desktop window (WebView2 on Windows or a browser)
node bin/toki-tiles.mjs ui

# Print a compact summary without the grid
node bin/toki-tiles.mjs --summary

# Output raw aggregated JSON
node bin/toki-tiles.mjs --json
```

### CLI Options

- `ui` (`open`, `web`, `gui`): Launch local `127.0.0.1` server and open standalone desktop window
- `mcp`: Run stdio MCP App server (for Antigravity 2.0 plugin mode)
- `--summary`: Print compact terminal summary without the heatmap grid
- `--json`: Output aggregated JSON and exit
- `--port=<N>`: Bind local HTTP server on a specific `127.0.0.1` port
- `--browser`: Open normal browser tab instead of the standalone window
- `--no-open`: Print local server URL without launching a window
- `--source=<id>`: Filter by tool (`all`, `antigravity`, `codex`, `grok`, `dsh`, `claude-code`, `mimocode`, `opencode`, `kimi`, `gemini-cli`, `zcode`, `qwen`, `copilot`, `vscode`, `csv`, `cursor`, `pi`, `openclaw`)
- `--range=<rolling52w|YYYY>` / `--year=<YYYY>`: Select rolling 52 weeks or a calendar year
- `--no-cache`: Bypass incremental cache write

## Antigravity 2.0 MCP App Mode (Optional)

You can also symlink or copy this directory into `~/.gemini/config/plugins/toki-tiles` and reload MCP servers to open `Token Activity` inside Antigravity via the `open_tiles` tool.

## Development

```bash
npm install        # installs devDependencies (esbuild, @modelcontextprotocol/ext-apps)
npm run build      # bundles ui/src/* into self-contained dist/app.html
npm run build:icon # regenerates multi-size assets/icon.ico
npm run build:windows # builds dist/windows on Windows using the .NET SDK and NuGet
npm test           # runs unit tests in test/unit.test.mjs
```

Want to add support for another AI tool? See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
