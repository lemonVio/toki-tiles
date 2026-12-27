#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderTerminalOutput } from '../src/cli/render.mjs';
import { aggregateTilesData } from '../src/core/aggregator.mjs';
import { resolveDataDir } from '../src/core/cache.mjs';
import { VALID_SOURCES } from '../src/core/utils.mjs';
import { startMcpServer } from '../src/server/mcp.mjs';
import { startWebServer } from '../src/server/web.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8'));

function printHelp() {
  console.log(`toki-tiles v${PKG.version} — Local-only multi-AI token activity heatmap

Usage:
  toki-tiles [options]           Render 52-week colored heatmap in your terminal
  toki-tiles ui [options]        Open interactive desktop window (Windows WebView2, Chromium app or browser)
  toki-tiles mcp [options]       Run stdio MCP App server (Antigravity 2.0 plugin mode)

Options:
  --source=<id>                  Filter source: ${[...VALID_SOURCES].join(', ')}
  --range=<rolling52w|YYYY>      Rolling 52 weeks (default) or a calendar year
  --year=<YYYY>                  Alias for --range=<YYYY>
  --summary                      Print compact terminal summary without the heatmap grid
  --json                         Output raw JSON payload and exit
  --port=<N>                     Bind local web UI on port N (default: random free port)
  --browser                      In "ui" mode, open in normal browser tab instead of --app window
  --no-open                      In "ui" mode, print URL without launching browser
  --no-cache                     Skip writing incremental cache
  --data-dir=<path>              Custom directory for prefs & cache (default: ~/.toki-tiles)
  -h, --help                     Show this help message
  -v, --version                  Show version number
`);
}

function parseArgs(argv) {
  let command = 'cli';
  let source = null;
  let range = null;
  let summary = false;
  let json = false;
  let port = 0;
  let forceBrowser = false;
  let noOpen = false;
  let noCache = false;
  let autoExit = false;
  let help = false;
  let version = false;

  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('-') && rest.length === 0 && ['ui', 'open', 'web', 'gui', 'mcp'].includes(a)) {
      command = a === 'mcp' ? 'mcp' : 'ui';
      continue;
    }
    if (a === '-h' || a === '--help') help = true;
    else if (a === '-v' || a === '--version') version = true;
    else if (a === '--summary') summary = true;
    else if (a === '--json') json = true;
    else if (a === '--browser') forceBrowser = true;
    else if (a === '--no-open') noOpen = true;
    else if (a === '--no-cache') noCache = true;
    else if (a === '--auto-exit') autoExit = true;
    else if (a.startsWith('--source=')) source = a.slice('--source='.length).trim();
    else if (a === '--source' && argv[i + 1]) source = argv[++i].trim();
    else if (a.startsWith('--range=')) range = a.slice('--range='.length).trim();
    else if (a === '--range' && argv[i + 1]) range = argv[++i].trim();
    else if (a.startsWith('--year=')) range = a.slice('--year='.length).trim();
    else if (a === '--year' && argv[i + 1]) range = argv[++i].trim();
    else if (a.startsWith('--port=')) port = Number(a.slice('--port='.length)) || 0;
    else if (a === '--port' && argv[i + 1]) port = Number(argv[++i]) || 0;
    else rest.push(a);
  }

  return { command, source, range, summary, json, port, forceBrowser, noOpen, noCache, autoExit, help, version };
}

function findChromiumAppBinary() {
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || '';
    const candidates = [
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      local ? path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
    ].filter(Boolean);
    return candidates.find((p) => fs.existsSync(p)) || null;
  }

  if (process.platform === 'darwin') {
    const candidates = [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ];
    return candidates.find((p) => fs.existsSync(p)) || null;
  }

  const candidates = [
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function launchSystemBrowser(url) {
  if (process.platform === 'win32') {
    execFile('cmd.exe', ['/c', 'start', '', url], { windowsHide: true }, () => {});
  } else if (process.platform === 'darwin') {
    execFile('open', [url], () => {});
  } else {
    execFile('xdg-open', [url], () => {});
  }
}

function launchGuiWindow(url, forceBrowser, dataDir) {
  if (!forceBrowser) {
    const host = path.resolve(__dirname, '../dist/windows/Toki Tiles.exe');
    if (process.platform === 'win32' && fs.existsSync(host)) {
      // Some managed desktops reject WebView2 storage under the user profile.
      // Try a private local directory alongside a writable checkout before Chromium.
      const profiles = [path.join(dataDir, 'webview'), path.resolve(__dirname, '../.toki-webview')];
      if (fs.existsSync(path.join(profiles[1], 'EBWebView')) && !fs.existsSync(path.join(profiles[0], 'EBWebView'))) {
        profiles.reverse();
      }
      const launchHost = () => {
        const profile = profiles.shift();
        if (!profile) return launchChromium(url, dataDir);
        try {
          fs.mkdirSync(profile, { recursive: true, mode: 0o700 });
          fs.accessSync(profile, fs.constants.W_OK);
        } catch {
          return launchHost();
        }
        const child = spawn(host, [url, profile], { stdio: 'ignore' });
        child.once('error', () => launchChromium(url, dataDir));
        child.once('exit', code => {
          if (code === 2) launchHost();
          else if (code) launchChromium(url, dataDir);
        });
      };
      launchHost();
      return 'app';
    }
    return launchChromium(url, dataDir);
  }
  launchSystemBrowser(url);
  return 'browser';
}

function launchChromium(url, dataDir) {
  const bin = findChromiumAppBinary();
  if (bin) {
    try {
      const profileDir = path.join(dataDir, 'app-profile');
      fs.mkdirSync(profileDir, { recursive: true });
      const child = spawn(
        bin,
        [
          `--user-data-dir=${profileDir}`,
          '--disable-extensions',
          '--disable-features=Translate,msEdgeTranslate',
          '--no-first-run',
          '--no-default-browser-check',
          `--app=${url}`,
          '--window-size=1180,700',
          '--class=toki-tiles',
        ],
        {
          detached: true,
          stdio: 'ignore',
        }
      );
      child.once('error', () => launchSystemBrowser(url));
      child.unref();
      return 'app';
    } catch {
      // Fall through to system browser
    }
  }
  launchSystemBrowser(url);
  return 'browser';
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }
  if (opts.version) {
    console.log(PKG.version);
    return;
  }

  const dataDir = resolveDataDir();
  if (opts.source && !VALID_SOURCES.has(opts.source)) {
    console.error(`Invalid --source "${opts.source}". Valid options: ${[...VALID_SOURCES].join(', ')}`);
    process.exitCode = 1;
    return;
  }

  if (opts.command === 'mcp') {
    startMcpServer({ dataDir, skipCacheWrite:opts.noCache });
    return;
  }

  if (opts.command === 'ui') {
    const srv = await startWebServer({
      port: opts.port,
      dataDir,
      skipCacheWrite: opts.noCache,
      initialRange: opts.range,
      initialSource: opts.source,
      autoExitOnClose: opts.autoExit,
      onAutoExit: () => process.exit(0),
    });
    console.log(`toki-tiles UI listening on ${srv.url}`);
    if (!opts.noOpen) {
      const mode = launchGuiWindow(srv.url, opts.forceBrowser, dataDir);
      if (mode === 'app') console.log('Launched standalone app window. Press Ctrl+C to stop the local server.');
      else console.log('Opened in default browser. Press Ctrl+C to stop the local server.');
    } else {
      console.log('Press Ctrl+C to stop the local server.');
    }
    const shutdown = async () => {
      await srv.close();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    return;
  }

  const data = await aggregateTilesData({
    dataDir,
    range: opts.range || 'rolling52w',
    source: opts.source || 'all',
    includeCache: true,
    skipCacheWrite: opts.noCache,
  });

  if (opts.json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }

  process.stdout.write(renderTerminalOutput(data, { summaryOnly: opts.summary }));
}

main().catch((err) => {
  console.error('[toki-tiles] fatal:', err?.message || err);
  process.exit(1);
});
