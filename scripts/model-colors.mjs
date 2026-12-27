import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {FAMILIES} from '../src/core/families.mjs';

const rules = fs.readFileSync(new URL('../src/core/families.mjs',import.meta.url),'utf8').replace(/^export /gm,'');
const chips = Object.values(FAMILIES).map(f=>'<i style="background:'+f.dark+'"></i>').join('');
const entries = Object.entries(FAMILIES).map(([id,f])=>`
  <tr data-id="${id}"><th scope="row">${f.label}</th><td>${f.vendor || '—'}</td>
  <td class="night"><b style="background:${f.dark}"></b>${f.dark}</td>
  <td class="day"><b style="background:${f.light}"></b>${f.light}</td></tr>`).join('');
const out = fileURLToPath(new URL('../docs/previews/model-colors.html',import.meta.url));
fs.writeFileSync(out,`<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>toki-tiles · 模型识别与配色</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0c1119;color:#f0f3f7;font:14px/1.6 'Segoe UI','Microsoft YaHei',sans-serif}
main{max-width:810px;margin:auto;padding:44px 24px}header{display:flex;align-items:center;justify-content:space-between;color:#b4c5df}
header strong{letter-spacing:.2px}i,b{display:inline-block;border-radius:4px;width:10px;height:10px;margin:0 2px}h1{font-size:26px;font-weight:600;margin:26px 0 6px}
p{margin:0 0 18px;color:#a8b4c6}section{position:sticky;top:0;background:#0c1119;padding:10px 0 16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
input{width:100%;border:1px solid #344259;background:#121c29;padding:13px 15px;border-radius:10px;color:inherit;font:15px Consolas,monospace}input:focus{outline:1px solid #72bcf6}
output{margin-right:auto;font-weight:600}button{border:0;background:#1d2b3d;font:inherit;color:#c0d7f0;cursor:pointer;padding:4px 10px;border-radius:6px}button:hover{background:#30455c}
table{width:100%;border-spacing:0;text-align:left;table-layout:fixed;border-radius:14px;overflow:hidden}
td,th{padding:9px 14px;overflow-wrap:anywhere}tbody th{font-weight:600}td{color:#b8c6db}
tr{background:#151e2a}tr:nth-child(even){background:#121a24}thead th{font-size:12px;font-weight:500;color:#abb9cc;background:#202d3e}
td:is(.night,.day){font:14px Consolas,monospace;white-space:nowrap}b{width:17px;height:17px;margin:0 12px 0 0;vertical-align:middle}
.night{background:#101720;color:#e6ecf4}.day{background:#f7f9fc;color:#253046}
tr.active{background:#254060;box-shadow:inset 3px 0 #8fd7ff}tr.active td:is(.night,.day){box-shadow:inset 0 -1px #73b8ee,inset 0 1px #73b8ee}
@media(max-width:600px){main{padding:22px 10px}td,th{padding:9px 5px;font-size:12px}td:is(.night,.day){font-size:11px}b{margin-right:4px;width:11px;height:11px}i{width:5px;height:7px;margin:1px}button{font-size:11px}output{width:100%}}
</style><main><header><strong>toki-tiles</strong><div>${chips}</div></header>
<h1>模型识别与配色</h1><p>输入模型 ID，离线查看应用如何识别它。每个系列沿用品牌或产品的代表色，深浅模式分别调整明度。</p>
<section><input aria-label="模型 ID" type="text" autocomplete="off" spellcheck="false" value="openai/moonshotai/kimi-k2.5" placeholder="输入模型 ID">
<output aria-live="polite"></output><button>deepseek-v4</button><button>claude-sonnet</button><button>my-alias</button></section>
<table><thead><tr><th>模型系列</th><th>厂商</th><th class="night">深色模式</th><th class="day">浅色模式</th></tr></thead><tbody>${entries}</tbody></table></main>
<script>
${rules}
const input=document.querySelector('input'),out=document.querySelector('output');
function update(){
  const key=input.value.trim()?classifyPool(input.value):null;
  const f=FAMILIES[key];
  out.textContent=f?f.label+' · '+(f.vendor||'无法确定厂商'):'等待输入';
  out.style.color=f&&f.vendor?'color-mix(in srgb, '+f.dark+' 78%, white)':'#b8c6db';
  document.querySelectorAll('[data-id]').forEach(tr=>tr.classList.toggle('active',tr.dataset.id===key));
}
input.oninput=update;
document.querySelectorAll('button').forEach(b=>b.onclick=()=>{input.value=b.textContent;update()});
update();
</script></html>`);
