import { DEFAULT_INK_BALANCE } from '../src/core/signature-ink.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(__dirname, 'src');
const distDir = path.join(rootDir, 'dist');

// Distribute the license text shipped with each dependency included in the UI.
function writeNotices(metafile) {
  const packages = new Set();
  for (const file of Object.keys(metafile.inputs)) {
    const match = file.match(/^((?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+)\//);
    if (match) packages.add(match[1]);
  }
  const notices = ['Third-party components bundled in toki-tiles (dist/app.html)'];
  for (const dir of [...packages].sort()) {
    const read = file => fs.readFileSync(path.resolve(rootDir, dir, file), 'utf8');
    const {name, version} = JSON.parse(read('package.json'));
    notices.push(name + ' ' + version, read('LICENSE').trimEnd());
    if (fs.existsSync(path.resolve(rootDir, dir, 'NOTICE'))) notices.push(read('NOTICE'));
  }
  fs.writeFileSync(path.join(distDir, 'THIRD_PARTY_NOTICES.txt'), notices.join('\n\n') + '\n');
}

async function build() {
  fs.mkdirSync(distDir, { recursive: true });

  const jsResult = await esbuild.build({
    absWorkingDir: rootDir,
    metafile: true,
    loader: { '.svg': 'dataurl' },
    entryPoints: [path.join(srcDir, 'app.js')],
    bundle: true,
    minify: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2022'],
    write: false,
  });

  const cssResult = await esbuild.build({
    stdin: { contents: '@import "./styles.css"; @import "./daily.css"; @import "./dashboard.css";', loader:'css', resolveDir:srcDir },
    loader: { '.svg': 'dataurl' },
    bundle: true,
    minify: true,
    write: false,
  });

  const jsCode = jsResult.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
  const cssCode = cssResult.outputFiles[0].text.replace(/<\/style>/gi, '<\\/style>');
  const logoSvg = fs.readFileSync(path.join(rootDir, 'assets', 'logo.svg'), 'utf8').trim();
  const faviconDataUri = `data:image/svg+xml,${encodeURIComponent(logoSvg)}`;

  const html = `<!DOCTYPE html>
<html lang="en" translate="no" class="notranslate">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="google" content="notranslate">
  <title>toki-tiles</title>
  <link rel="icon" type="image/svg+xml" href="${faviconDataUri}">
  <link rel="alternate icon" href="/favicon.ico">
  <style>${cssCode}</style>
</head>
<body>
  <div id="titlebar" class="hidden">
    <svg class="titlebar-logo" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1" y="8" width="6.5" height="6.5" rx="1.7" fill="var(--hm-1)"/>
      <rect x="4.4" y="4.5" width="6.8" height="6.8" rx="1.8" fill="var(--hm-3)"/>
      <rect x="8" y="1" width="7" height="7" rx="2" fill="var(--hm-4)"/>
    </svg><strong>toki-tiles</strong>
    <button data-window="minimize" aria-label="Minimize"><svg viewBox="0 0 16 16"><path d="M2 8h12"/></svg></button>
    <button data-window="maximize" aria-label="Maximize"><svg viewBox="0 0 16 16"><rect x="2.5" y="2.5" width="11" height="11" rx="1"/><path d="M5 5V2.5h8.5V11H11M2.5 5H11v8.5H2.5Z"/></svg></button>
    <button data-window="close" aria-label="Close"><svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3L3 13"/></svg></button>
  </div>
  <div class="stage">
    <div id="dashboard" class="dashboard">
      <main id="card" class="card" role="region" aria-label="Token Activity">
        <header class="card-header">
          <div class="header-left">
            <h1 id="card-title" class="card-title">Token Activity</h1>
            <div id="source-wrap" class="popover-wrap hidden">
              <button type="button" id="source-btn" class="popover-trigger" aria-haspopup="listbox">
                <span id="source-label">All Tools</span>
                <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>
              </button>
              <div id="source-menu" class="popover-menu hidden" role="listbox"></div>
            </div>
            <div id="range-wrap" class="popover-wrap hidden">
              <button type="button" id="range-btn" class="popover-trigger" aria-haspopup="listbox">
                <span id="range-label">Last 52 Weeks</span>
                <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>
              </button>
              <div id="range-menu" class="popover-menu hidden" role="listbox"></div>
            </div>
          </div>
          <div class="header-right">
            <nav class="view-tabs" role="tablist" aria-label="Chart mode">
              <button type="button" id="tab-daily" class="view-tab active" data-view="daily" role="tab">Daily</button>
              <button type="button" id="tab-weekly" class="view-tab" data-view="weekly" role="tab">Weekly</button>
              <button type="button" id="tab-total" class="view-tab" data-view="total" role="tab">Total</button>
            </nav>
            <div class="header-actions">
              <button type="button" id="btn-theme" class="icon-btn" aria-label="Theme" aria-haspopup="dialog" aria-controls="theme-popover">
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <circle cx="8" cy="8" r="5.5"/>
                  <path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" stroke="none"/>
                </svg>
              </button>
              <button type="button" id="btn-export" class="icon-btn" aria-label="Export PNG">
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M8 2.5v7.5"/>
                  <path d="M5 7l3 3 3-3"/>
                  <path d="M2.5 11.5v1.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1.5"/>
                </svg>
              </button>
            </div>
          </div>
        </header>

        <div class="highlights">
          <div><section id="milestone-strip" class="milestone-strip hidden" aria-label="Usage milestones"></section></div>
        </div>

        <div id="chart-wrap" class="chart-wrap">
          <div id="chart-inner" class="chart-inner"></div>
        </div>

        <footer class="card-footer">
          <div class="footer-row">
            <div class="footer-left">
              <div id="quota-stats" class="quota-stats"></div>
            </div>
            
            <div class="footer-right">
              <div id="pool-list" class="pool-list"></div>
            </div>
          </div>
          <canvas id="hairline-bar" class="hairline-bar" aria-hidden="true"></canvas>
        </footer>
        <div class="bottom-slot hidden" id="bottom-slot">
          <div class="summary-row" id="summary-row"></div>
        <section id="day-drawer" class="day-drawer" aria-live="polite">
          <div class="day-drawer-inner">
            <div class="day-drawer-bar">
              <div class="drawer-left">
                <span id="drawer-date" class="drawer-date"></span>
                <span class="drawer-sep">·</span>
                <span class="drawer-model-wrap">
                  <span id="drawer-model-dot" class="pool-dot hidden"></span>
                  <button type="button" id="drawer-model" class="drawer-model"></button>
                  <button type="button" id="drawer-more-badge" class="drawer-more-badge hidden"></button>
                </span>
              </div>
              <div id="drawer-sessions" class="drawer-sessions"></div>
              <button type="button" id="drawer-action" class="drawer-action hidden"></button>
              <button type="button" id="drawer-close" aria-label="Close">×</button>
            </div>
          </div>
        </section>

        </div>
        <section id="insights-section" class="insights-section hidden" aria-label="Usage insights">
          <div class="insights-inner">
            <h2 id="insights-title" class="insights-title">Insights</h2>
            <div id="metric-rows"></div>
          </div>
        </section>
      </main>

      <div id="read-status" role="status" class="hidden"></div>
      <div id="tooltip" class="tooltip" role="tooltip">
        <div class="tooltip-head">
          <span id="tooltip-date" class="tooltip-date"></span>
          <span id="tooltip-count" class="tooltip-count"></span>
        </div>
        <div id="tooltip-bar" class="tooltip-bar"><i class="seg-in"></i><i class="seg-cache"></i><i class="seg-out"></i></div>
        <div id="tooltip-sub" class="tooltip-sub"></div>
        <input id="skill-filter" class="hidden" type="search" placeholder="Find a skill or tool" aria-label="Filter skills by name or tool" autocomplete="off">
        <div id="tooltip-list" class="tooltip-list"></div>
      </div>
    </div>
  </div>

  <dialog id="source-details" aria-labelledby="coverage-title">
    <div class="modal-header">
      <div><h2 id="coverage-title">Data sources</h2><span id="coverage-time"></span></div>
      <form method="dialog"><button aria-label="Close data sources" class="btn modal-close" autofocus><svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3L3 13"/></svg></button></form>
    </div>
    <div id="coverage-list"></div>
    <div class="recorded-toggle">
      <label><input id="recorded-only" type="checkbox"> Recorded days only</label>
      <button type="button" id="csv-import" hidden>Import CSV</button>
      <input type="file" id="csv-file" accept=".csv,.tsv,text/csv,text/tab-separated-values" hidden>
    </div>
    <p>Exclude usage assigned by turn count, last update or session shutdown. Applies to this window only.</p>
    <section id="csv-preview" hidden>
      <p role="status" id="csv-status"></p>
      <div>
        <a download="toki-tiles-template.csv" href="data:text/csv;charset=utf-8,date%2Cmodel%2Cinput_tokens%2Coutput_tokens%2Ccache_read%2Ccache_write%0A">CSV template</a>
        <button id="csv-cancel" type="button">Cancel</button>
        <button id="csv-save" type="button">Import</button>
      </div>
    </section>
  </dialog>
  <div id="theme-modal" class="modal-backdrop theme-modal-backdrop hidden" role="presentation">
    <div id="theme-popover" class="modal-panel theme-modal-panel" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="theme-modal-title"></div>
  </div>
  <div id="share-modal" aria-labelledby="share-modal-title" class="modal-backdrop hidden" role="dialog" aria-modal="true">
    <div class="modal-panel">
      <div class="modal-header">
        <h2 id="share-modal-title"></h2>
        <div id="share-layout" role="group" aria-label="Card layout">
          <button type="button" data-format="classic" aria-pressed="true">Classic</button>
          <button type="button" data-format="year" aria-pressed="false">Year</button>
          <button type="button" data-format="square" aria-pressed="false">Calendar</button>
          <button type="button" data-format="orbit" aria-pressed="false">Orbit</button>
        </div>
        <button type="button" id="btn-share-close" class="btn" aria-label="Close"><svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3L3 13"/></svg></button>
      </div>
      <img id="share-preview-img" class="share-preview-img" alt="toki-tiles share card">
      <div id="share-editor" hidden>
        <div id="share-text" class="share-options" hidden>
          <input id="share-title" aria-label="Card title" placeholder="Card title" maxlength="48">
          <input id="share-signature" aria-label="Signature" placeholder="Name or short note" maxlength="32">
          <input hidden id="signature-file" type="file" accept=".svg,.png" aria-label="Signature file">
          <button type="button" class="btn" id="signature-choose" hidden>Signature file</button>
          <button type="button" class="btn" id="signature-restore" hidden>Restore</button>
          <label hidden><input type="checkbox" id="share-personal"> Signature</label>
          <button hidden type="button" class="btn" id="share-ink" aria-label="Signature ink" aria-controls="ink-controls" aria-expanded="false"><i></i>Ink</button>
          <div id="ink-controls" hidden>
            <select id="ink-mode" aria-label="Signature style">
              <option value="solid">Solid</option>
              <option value="gradient">Gradient</option>
              <option value="fade">Soft fade</option>
            </select>
            <div id="ink-strip">
              <button class="btn" type="button" id="ink-start" aria-label="Start color"><i></i></button>
              <input type="range" id="ink-balance" min="5" max="95" value="${DEFAULT_INK_BALANCE}" aria-label="Gradient midpoint">
              <button class="btn" type="button" id="ink-end" aria-label="End color"><i></i></button>
            </div>
            <button class="btn" type="button" id="ink-swap" aria-label="Swap colors" title="Swap colors"><svg viewBox="0 0 24 24"><path d="M3 8h17l-4-4M21 16H4l4 4"/></svg></button>
            <button class="btn" type="button" id="ink-reset" title="Reset signature colors for this theme and mode">Reset</button>
            <button class="btn" type="button" id="ink-done">Done</button>
            <div id="ink-picker" hidden></div>
          </div>
          <label><input type="checkbox" id="share-script"> Handwritten</label>
        </div>
        <div id="signature-review" hidden>
          <span id="signature-name"></span>
          <button type="button" class="btn" id="signature-cancel">Cancel</button>
          <button type="button" class="btn primary" id="signature-apply">Use signature</button>
        </div>
        <div class="share-design" id="share-design" hidden></div>
        <div id="share-style" class="share-options" hidden>
        <select id="share-pattern" aria-label="Card background">
          <option value="auto">Use theme</option><option value="plain">Plain</option>
          <option value="glow">Soft light</option><option value="sakura">Petals</option>
          <option value="glacier">Ice</option><option value="moss">Pixels</option>
          <option value="violet">Stars</option><option value="celadon">Glaze</option>
        </select>
          <label><input type="checkbox" id="share-stats" checked> Highlights</label>
          <label><input type="checkbox" id="share-vendors" checked> Vendors</label>
          <label><input id="share-percent" type="checkbox" aria-label="Vendor percentages"> Percentages</label>
        </div>
      </div>
      <div class="modal-footer">
        <div id="share-tools" role="group" aria-label="Edit card">
          <button type="button" aria-expanded="false" aria-controls="share-text">Text</button>
          <button type="button" aria-expanded="false" aria-controls="share-design">Data</button>
          <button type="button" aria-expanded="false" aria-controls="share-style">Style</button>
        </div>
        <span id="share-status" class="share-status" role="status"></span>
        <div style="display:flex;gap:8px">
          <button type="button" id="btn-share-copy" class="btn"><svg viewBox="0 0 20 20"><rect x="7" y="7" width="10" height="10" rx="2"/><path d="M4 13H3V3h10v1"/></svg><span>Copy image</span></button>
          <button type="button" id="btn-share-save" class="btn primary"><svg viewBox="0 0 20 20"><path d="M10 2v11m-4-4 4 4 4-4M3 13v4h14v-4"/></svg><span>Save PNG</span></button>
        </div>
      </div>
    </div>
  </div>

  <script>${jsCode}</script>
</body>
</html>
`;

  const outPath = path.join(distDir, 'app.html');
  writeNotices(jsResult.metafile);
  fs.writeFileSync(outPath, html, 'utf8');
  // Keep stdout valid JSON when invoked by npm pack --json.
  console.error(`Built ${outPath} (${Buffer.byteLength(html, 'utf8')} bytes)`);
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
