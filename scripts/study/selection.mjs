// Run with node scripts/study/selection.mjs to produce a standalone comparison.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const { outputFiles } = await build({
  entryPoints: ['scripts/study/selection.js'], bundle: true, write: false, minify: true,
});
const css = readFileSync('ui/src/daily.css', 'utf8');
mkdirSync('docs/previews', { recursive: true });
writeFileSync('docs/previews/selection.html', `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Toki Tiles · 日期选中效果</title>
<style>
${css}
* {box-sizing:border-box}
body {margin:0;background:var(--trace-canvas);color:var(--trace-fg);font:14px/1.6 "Segoe UI","Microsoft YaHei",sans-serif}
main {max-width:1152px;margin:auto;padding:clamp(16px,4vw,48px)}
header,nav,footer,h2 {display:flex;align-items:center;gap:10px;flex-wrap:wrap}
header,footer {justify-content:space-between}
h1 {font-size:23px;letter-spacing:.02em;margin:0}
h2 {font-size:15px;font-weight:500;margin:0}
h2 b {color:var(--trace-accent);font:600 15px system-ui}
p,footer {color:var(--trace-fg-muted)}
p {margin:8px 0 24px}
button,select {cursor:pointer;border-radius:10px;border:1px solid color-mix(in srgb,var(--trace-fg) 14%,transparent);font:inherit;color:inherit;padding:6px 13px;background:var(--trace-card)}
button:hover,select:hover {border-color:var(--trace-accent)}
section {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}
article {padding:20px 22px 12px;border-radius:20px;background:linear-gradient(145deg,color-mix(in srgb,var(--trace-sky) 19%,var(--trace-card)),var(--trace-card));border:1px solid color-mix(in srgb,var(--trace-fg) 9%,transparent)}
svg {width:100%;display:block;margin:8px 0;overflow:visible}
footer {margin-top:20px;font-variant-numeric:tabular-nums}
.center .day-mark {stroke:none}
.pointer .day-mark,.focus .day-mark {display:none}
.pointer path {fill:var(--trace-pick);pointer-events:none}
.focus:has(.selected) .hm-cell:not(.selected) {opacity:.53}
.focus .selected {filter:drop-shadow(0 0 3px var(--hm-3))}
@media(max-width:740px){section{grid-template-columns:1fr}article{padding:15px}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style>
<main>
<header><h1>日期选中效果</h1><nav>
<select aria-label="主题" id="palette"></select><button id="mode">浅色模式</button>
</nav></header>
<p>点击任意有颜色的日期，四张图会同步切换。再次点击取消选中。</p>
<section>
<article><h2><b>A</b> 右上角标</h2><div class="corner"></div></article>
<article><h2><b>B</b> 中心圆点</h2><div class="center"></div></article>
<article><h2><b>C</b> 上方指针</h2><div class="pointer"></div></article>
<article><h2><b>D</b> 周围变暗</h2><div class="focus"></div></article>
</section>
<footer><output></output><nav><button id="prev">上一个</button><button id="next">下一个</button><button id="clear">取消选中</button></nav></footer>
</main>
<script>${outputFiles[0].text.replaceAll('</script>', '<\\/script>')}</script></html>`);
