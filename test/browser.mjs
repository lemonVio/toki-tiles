// Run after npm run build with Playwright installed, or point PLAYWRIGHT_PATH at its entry module.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startWebServer } from '../src/server/web.mjs';
import { DatabaseSync } from 'node:sqlite';
import { savePrefs } from '../src/core/cache.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_PATH ? pathToFileURL(process.env.PLAYWRIGHT_PATH) : 'playwright');
const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'toki-browser-'));
const projects = path.join(homeDir, '.claude', 'projects', 'demo');
fs.mkdirSync(projects, { recursive: true });
const models = ['gpt-5', 'gemini-pro', 'claude-sonnet', 'deepseek-v4', 'grok-4', 'glm-5', 'gpt-4'];
for (const [i, model] of models.entries()) {
  const rows = [{ type: 'summary', summary: 'Building a local dashboard with activity and model details' }];
  for (let day = 0; day < 320; day++) {
    const noise = (Math.sin(day * 931.8) + 1) / 2;
    if (day === 92 || day === 122) continue;
    if ((day < 93 || day > 121) && day !== 15 && day > 4 && (noise < .08 || day % 13 === 6 || (day > 236 && day % 3))) continue;
    const timestamp = new Date();
    timestamp.setDate(timestamp.getDate() - day);
    if (day) timestamp.setHours((9 + (day * 7 + i) % 15 + (day % 5 === 0 ? 5 : 0)) % 24);
    const size = day === 15 ? 9000000 : Math.round(500 + noise ** 2 * 2100000 * (1 - day / 460));
    rows.push({ timestamp, type: 'assistant', requestId: String(day), message: { model,
      usage: { input_tokens: size * (7 - i), output_tokens: 2100, cache_read_input_tokens: size * 2 } } });
  }
  fs.writeFileSync(path.join(projects, i + '.jsonl'), rows.map(r => JSON.stringify(r)).join('\n'));
}
const sessions = path.join(homeDir, '.codex', 'sessions');
fs.mkdirSync(sessions, { recursive: true });
const zdir = path.join(homeDir,'.zcode','cli','db');
fs.mkdirSync(zdir,{recursive:true});
const zdb = new DatabaseSync(path.join(zdir,'db.sqlite'));
zdb.exec('CREATE TABLE model_usage(id, session_id, model_id, started_at, input_tokens, output_tokens)');
zdb.close();
const state = new DatabaseSync(path.join(homeDir,'.codex','state_5.sqlite'));
state.exec('CREATE TABLE threads(id,model,tokens_used,updated_at)');
state.prepare('INSERT INTO threads VALUES(?,?,?,?)').run('older','gpt-5',5000000,Date.now());
state.close();
fs.writeFileSync(path.join(sessions, 'demo.jsonl'), [
  { type: 'session_meta', payload: { id: 'demo' } },
  { type: 'turn_context', payload: { model: 'gpt-5', effort: 'high' } },
  { type: 'event_msg', timestamp: new Date(), payload: { type: 'token_count', info: {
    total_token_usage: { input_tokens: 15000000, output_tokens: 125000 },
  } } },
].map(r => JSON.stringify(r)).join('\n'));
savePrefs(homeDir, { locale: process.env.TEST_LANG || 'en', colorScheme: 'dark' });
for (const name of ['design','docs','git','localization','markdown','notes','pdf','slides','testing','web']) {
  for (const source of name === 'design' ? ['.agents','.codex'] : ['.codex']) {
    const dir = path.join(homeDir, source, 'skills', name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), '');
  }
}
const pluginSkill = path.join(homeDir,'.gemini','config','plugins','chrome-devtools-plugin','skills','a11y-debugging');
fs.mkdirSync(pluginSkill,{recursive:true});
fs.writeFileSync(path.join(pluginSkill,'SKILL.md'),'');
fs.mkdirSync(path.join(homeDir, '.codex', 'skills', 'shared'));
const server = await startWebServer({ dataDir: homeDir, overrides: { homeDir } });
let browser;
try {
  browser = await chromium.launch({ channel: process.env.TEST_BROWSER || 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1164, height: 650 } });
  const errors = [];
  page.on('pageerror', e => { errors.push(e); console.error(e); });
  const snap = async name => {
    // Style checks after this point need settled transitions even without screenshots.
    await page.waitForTimeout(300);
    if (!process.env.TEST_SHOTS) return;
    await page.screenshot({ path: path.join(process.env.TEST_SHOTS, name + '.png') });
  };
  const dimensions = () => page.evaluate(() => [document.documentElement.scrollHeight, document.documentElement.scrollWidth,
    document.querySelector('#chart-wrap').getBoundingClientRect().top]);
  page.setDefaultTimeout(5000);
  await page.goto(server.url, { waitUntil: 'domcontentloaded' });
  await page.click('#source-btn');
  await page.click('.coverage-link');
  await page.waitForSelector('#source-details[open]');
  assert.match(await page.innerText('#coverage-list'), /Claude Code/);
  assert.doesNotMatch(await page.innerText('#coverage-list'), /ZCode/);
  assert.match(await page.innerText('#coverage-list'), /by last update/);
  const withEstimates = await page.evaluate(()=>document.querySelector('#chart-inner').__ctx.data.stats.totalTokens);
  await snap('data-sources');
  await page.check('#recorded-only');
  await page.waitForSelector('#source-label:text("Recorded")');
  assert.equal(await page.evaluate(()=>document.querySelector('#chart-inner').__ctx.data.stats.totalTokens),withEstimates - 5000000);
  await page.click('#source-btn');
  await page.click('.coverage-link');
  await page.uncheck('#recorded-only');
  await page.waitForFunction(()=>!document.querySelector('#source-label').innerText.includes('Recorded'));
  const checkAlignment = async () => {
    const boxes = await page.locator('.milestone-cell').evaluateAll(nodes => nodes.map(node => {
      const box = node.getBoundingClientRect();
      const value = node.querySelector('.milestone-value').getBoundingClientRect();
      const label = node.querySelector('.milestone-label').getBoundingClientRect();
      return [value.top, label.top, value.left + value.width / 2 - box.left - box.width / 2, label.width - box.width];
    }));
    assert.equal(boxes.length,5);
    for (const [top,label,offset,overlap] of boxes) {
      assert.ok(Math.abs(offset) < .5 && overlap <= 0, JSON.stringify(boxes));
      if (page.viewportSize().width >= 680) {
        assert.ok(Math.abs(top-boxes[0][0]) < .5 && Math.abs(label-boxes[0][1]) < .5, JSON.stringify(boxes));
      }
    }
  };
  await page.waitForSelector('.deeper');
  assert.equal(await page.locator('#milestone-strip:visible').count(),0);
  await page.click('.deeper');
  await page.waitForSelector('#milestone-strip [data-stat=peakDay]');
  await checkAlignment();
  await page.click('[data-stat=activeDays]');
  await page.mouse.move(1,1);
  await page.waitForSelector('.tooltip.pinned .month-plot:visible');
  assert.match(await page.innerText('#tooltip-count'), /% active/);
  const month=page.locator('.month-plot button').first();
  await month.click();
  assert.equal(await page.innerText('.month-readout'),(await month.getAttribute('aria-label')).replace(/ +/g,' '));
  const firstMonthTotal=await page.evaluate(()=>{
    const days=document.querySelector('#chart-inner').__ctx.data.days.filter(d=>d.d&&!d.inactive&&!d.future);
    return days.filter(d=>d.d.slice(0,7)===days[0].d.slice(0,7)).reduce((sum,d)=>sum+d.t,0);
  });
  await page.locator('.month-plot button').last().hover();
  await page.mouse.move(1,1);
  assert.ok((await page.innerText('.month-readout')).endsWith(firstMonthTotal.toLocaleString('en-US')+' tokens'));
  assert.equal(await page.locator('.month-plot button').evaluateAll(bars =>
    bars.reduce((n,bar)=>n+Number(bar.firstChild.textContent),0)),
    parseInt(await page.innerText('[data-stat=activeDays] .milestone-value')));
  await page.keyboard.press('Escape');
  await page.click('.customize');
  // Longest Streak starts in the summary. Free it before assigning it to a highlight.
  await page.locator('.slots').nth(1).locator('.slot').first().click();
  await page.locator('.alternative').filter({hasText:'Output Tokens'}).click();
  await page.click('.slots .slot:nth-child(4)');
  await page.locator('.alternative').filter({hasText:'Longest Streak'}).click();
  await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/prefs')),page.click('.apply')]);
  await page.reload();
  const peak = page.locator('#milestone-strip [data-stat=peakDay]');
  await page.click('.deeper');
  await peak.waitFor();
  assert.equal(await page.locator('.patterns,.insight-tab').count(),0);
  assert.equal(await page.locator('.groups .group:visible').count(),3);
  const newest=await page.evaluate(()=>{
    const days=Object.entries(document.querySelector('#chart-inner').__ctx.data.dayDetails).sort(([a],[b])=>b.localeCompare(a));
    return [...new Set(days.flatMap(([,d])=>d.models.filter(m=>m.tokens>0).map(m=>m.name)))].slice(0,3);
  });
  await page.click('[data-stat=recentModels]');
  const detailNames=await page.locator('.tooltip.pinned').textContent();
  assert.equal(newest.length,3);
  for(const [idx,name] of newest.entries()){
    assert.ok(detailNames.includes(name));
    if(idx) assert.ok(detailNames.indexOf(name)>detailNames.indexOf(newest[idx-1]));
  }
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-stat=installedSkills] .metric-val').textContent(), '11');
  await page.click('[data-stat=installedSkills]');
  await snap('skills');
  assert.equal(await page.locator('.skill-row').evaluateAll(rows => new Set(rows.map(row=>row.offsetHeight)).size),1);
  assert.equal(await peak.evaluate(el => getComputedStyle(el.querySelector('.milestone-label'),'::after').content), 'none');
  await page.fill('#skill-filter','Agents');
  assert.equal(await page.locator('#tooltip-list .tooltip-list-row:visible').count(),1);
  assert.match(await page.locator('#tooltip-list .tooltip-list-row:visible').innerText(), /design/);
  await page.waitForSelector('.tooltip.pinned');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.preset-btn').count(), 6);
  assert.equal(await page.locator('.swatch-dot').count(), 12);
  await snap('overview');
  await checkAlignment();
  await page.click('#tab-total');
  await snap('total');
  const actual = await (await page.request.get(server.url + 'api/data?filter=1')).json();
  const active = actual.days.filter(day=>!day.future && !day.inactive);
  const pathD = await page.locator('.total-line').getAttribute('d');
  const samples = pathD.split(/[MC]/).slice(1).map(part=>Number(part.split(',').at(-1)));
  assert.equal(samples.length,active.length);
  const lastX = Number(pathD.split(' ').at(-1).split(',')[0]);
  const gridWidth = actual.weekCount * 15 - 3.5;
  assert.ok(Math.abs(lastX - gridWidth * actual.days.lastIndexOf(active.at(-1)) / (actual.days.length - 1)) < .00001);
  let cumulative = 0;
  for (const [i,day] of active.entries()) {
    cumulative += day.t;
    const exactY = 101.5 - cumulative / actual.stats.totalTokens * 77.5;
    assert.ok(Math.abs(samples[i] - exactY) <= (i && i < samples.length-1 ? .45001 : .00001));
    if(i) assert.ok(samples[i] <= samples[i-1]);
  }
  await page.click('#tab-daily');
  const brightDay = page.locator('.hm-cell.level-4-glow').first();
  const tileFill = el => getComputedStyle(el).fill;
  const originalGlow = await brightDay.evaluate(el => getComputedStyle(el).filter);
  assert.match(originalGlow, /^drop-shadow/);
  const originalFill = await brightDay.evaluate(tileFill);
  const reflection = page.locator('#chart-inner .day-reflection');
  const reflectedDays = await reflection.getAttribute('d');
  assert.ok(reflectedDays);
  await brightDay.hover();
  assert.equal(await page.locator('.day-light.lit').count(), 1);
  assert.equal(await brightDay.evaluate(tileFill), originalFill);
  await brightDay.click();
  await page.mouse.move(1,1);
  await snap('single');
  assert.equal(await page.locator('#chart-inner svg .day-mark:visible').count(),1);
  const checkHighlight = async () => {
    await page.waitForTimeout(280);
    const selected = page.locator('.hm-cell.selected');
    assert.ok(await selected.evaluate(el=>{
      const style = getComputedStyle(el);
      const mark = el.ownerSVGElement.querySelector('circle.day-mark');
      const badge = mark.getBBox();
      const tile = el.getBBox();
      return mark.getAttribute('visibility') === 'visible' &&
        badge.x < tile.x + tile.width && badge.x + badge.width > tile.x + tile.width &&
        badge.y < tile.y && badge.y + badge.height > tile.y &&
        !el.ownerSVGElement.querySelector('.today-mark') &&
        parseFloat(style.opacity) === 1 && style.transform === 'none';
    }));
  };
  await checkHighlight();
  assert.equal(await page.locator('.day-light.lit').count(), 0);
  assert.equal(await reflection.getAttribute('d'), reflectedDays);
  assert.equal(await page.locator('.hm-cell.selected').evaluate(tileFill), originalFill);
  assert.equal(await brightDay.evaluate(el => getComputedStyle(el).filter), originalGlow);
  assert.equal(await page.locator('.hm-cell.focus-muted').count(),0);
  const low = active.find(day=>day.l===1 && day.t>0);
  await page.locator('[data-date="'+low.d+'"]').click();
  await checkHighlight();
  await snap('low');
  await page.keyboard.press('Escape');
  await peak.click();
  await checkHighlight();
  await page.mouse.move(2,2);
  await snap('peak');
  await page.keyboard.press('Escape');
  await page.click('#tab-daily');
  for (const scale of [1, 1.25, 1.5, 1.75, 2]) {
    const tab = await browser.newPage({viewport:{width:1164,height:650}, deviceScaleFactor:scale});
    await tab.goto(server.url,{waitUntil:'domcontentloaded'});
    await tab.waitForSelector('.pool-chip');
    await tab.waitForTimeout(300);
    const rect = await tab.locator('#hairline-bar').boundingBox();
    const screenshot = await tab.screenshot({clip:{x:Math.floor(rect.x), y:Math.floor(rect.y)-3, width:Math.floor(rect.width), height:9}});
    const result = await tab.evaluate(async png=>{
      const img = new Image();img.src='data:image/png;base64,'+png;await img.decode();
      const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
      const pixels=ctx.getImageData(0,0,c.width,c.height).data;
      const rows = new Set();
      for(let x=2;x<c.width-2;x++) {
        const stripe=[];
        for(let y=0;y<c.height;y++){
          const offset=4*(x+y*c.width);
          if(Math.max(...pixels.slice(offset,offset+3))>115)stripe.push(y);
        }
        rows.add(stripe.join(','));
      }
      return [...rows];
    }, screenshot.toString('base64'));
    console.log('pixel rows',scale,result.slice(0,5));
    assert.equal(result.length,1);
    assert.ok(result[0].length);
    await tab.click('.deeper');
    await tab.waitForTimeout(300);
    await tab.locator('[data-stat=peakWeekday]').hover();
    await tab.waitForSelector('.tooltip.visible .rank-row');
    await tab.locator('.tooltip.visible').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    const origins=await tab.locator('.tooltip .rank-row').evaluateAll(rows=>
      rows.map(row=>row.getBoundingClientRect().bottom*devicePixelRatio));
    assert.equal(origins.length,7);
    assert.deepEqual(origins.map(y=>y-origins[0]),origins.map((_,i)=>i*28*scale),'Uneven weekday rules at '+scale);
    await tab.close();
  }
  const first = page.locator('.pool-chip').first();
  await first.hover();
  await page.waitForTimeout(450);
  assert.equal(await first.getAttribute('aria-pressed'), 'false');
  assert.ok(await page.locator('.tooltip.visible .rank-row').count() >= 2);
  await snap('vendorHover');
  const nextVendor = page.locator('.pool-chip').nth(1);
  await nextVendor.hover();
  await page.waitForFunction(name => document.querySelector('.tooltip.visible #tooltip-date')?.textContent === name,
    await nextVendor.innerText(), {timeout: 1000});
  assert.equal(await nextVendor.getAttribute('aria-pressed'), 'false');
  const transition = await first.evaluate(btn=>{
    btn.click();
    const metric = document.querySelector('[data-stat=totalTokens]');
    const incoming = metric.querySelector('.milestone-value');
    return [incoming.getAnimations().find(a=>a.id==='value-in')?.effect.getComputedTiming().endTime,
      document.querySelector('[data-stat=installedSkills] .metric-val').getAnimations().length];
  });
  assert.deepEqual(transition, [260, 0]);
  await checkAlignment();
  assert.equal(await first.getAttribute('aria-pressed'), 'true');
  await page.waitForTimeout(70);
  if (process.env.TEST_SHOTS) await page.screenshot({path:path.join(process.env.TEST_SHOTS,'mid.png')});
  await page.waitForTimeout(240);
  assert.equal(await page.locator('.digit-slide').count(),0);
  await first.evaluate(btn=>{btn.click();btn.click();btn.click();});
  await page.waitForTimeout(310);
  assert.equal(await page.locator('.digit-slide').count(),0);
  assert.equal(await first.getAttribute('aria-pressed'),'false');
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await first.evaluate(btn=>{
    btn.click();
    const count = document.querySelectorAll('.digit-slide').length + document.getAnimations().filter(a=>a.id==='value-in').length;
    btn.click();
    return count;
  }),0);
  await page.emulateMedia({reducedMotion:'no-preference'});
  const streak = page.locator('[data-stat=longestStreak]');
  await page.waitForTimeout(300);
  const baseColors = await page.locator('.hm-cell').evaluateAll(nodes=>Object.fromEntries(nodes.map(el=>[el.dataset.date, [getComputedStyle(el).fill,getComputedStyle(el).filter]])));
  await streak.click();
  assert.equal(await page.locator('.hm-cell.focus-day').count(),parseInt(await streak.innerText()));
  await page.mouse.move(2,2);
  await snap('streak');
  assert.ok(await page.locator('.focus-muted').evaluateAll(nodes =>
    nodes.length > 0 && nodes.every(el => getComputedStyle(el).filter === 'saturate(0.82)')));
  assert.equal(await page.locator('#chart-inner svg line:visible').count(),0);
  assert.equal(await page.locator('.focus-day').count(),29);
  assert.ok(await page.locator('.focus-day').evaluateAll((nodes,base)=>nodes.every(el=>getComputedStyle(el).filter===base[el.dataset.date][1] &&
    getComputedStyle(el).fill===base[el.dataset.date][0]),baseColors));
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.focus-muted').count(),0);
  await page.locator('.metric-row[data-stat=sessions]').hover();
  await page.waitForSelector('.tooltip.visible .month-plot');
  await snap('active');
  for (const [width, height] of [[1164,650], [1050,585], [850,580], [720,460], [1164,445], [935,512], [704,441], [1220,551], [1200,637], [390,780]]) {
    await page.setViewportSize({width,height});
    await page.click('#tab-weekly');
    await page.waitForTimeout(300);
    const before = await dimensions();
    await peak.click();
    await page.waitForSelector('.hm-cell.selected');
    assert.equal(await page.locator('.focus-day').count(), 1);
    await page.waitForSelector('#day-drawer.open');
    await page.waitForTimeout(300);
    assert.ok(await page.locator('.footer-row').isVisible());
    await checkAlignment();
    const after = await dimensions();
    console.log('viewport', width, height, after[0]);
    if (width >= 700) assert.ok(Math.abs(after[2] - before[2]) < 0.5);
    if (width >= 700) assert.equal(after[0],height);
    assert.equal(after[1],width);
    if (width === 704) await snap('compact');
    if (width === 1164) {
      if (height === 650) await snap('expanded');
      await page.click('#drawer-more-badge');
      assert.equal(await page.locator('.tooltip.pinned .tooltip-list-row').count(), 7);
      await snap('day');
      await page.keyboard.press('Escape');
    }
    await page.click('#drawer-close');
  }
  await page.setViewportSize({width:1164,height:650});
  await page.locator('[data-stat=peakWeekday]').hover();
  await page.waitForSelector('.tooltip.visible');
  await page.locator('[data-stat=peakWeekday]').click();
  assert.equal(await page.locator('.tooltip.pinned').count(), 0);
  await snap('weekday');
  for (const [key, selector] of [['topVendor','.rank-row'], ['codingRhythm','.hour-plot']]) {
    await page.locator('[data-stat=' + key + ']').hover();
    await page.waitForSelector('.tooltip.visible ' + selector);
    await snap(key);
  }
  await page.mouse.move(2, 2);
  await page.waitForSelector('.tooltip.visible', {state:'detached'});
  await page.keyboard.press('Escape');
  await page.click('#btn-theme');
  await page.locator('.theme-mode-btn').last().click();
  await page.keyboard.press('Escape');
  await page.mouse.move(2, 2);
  await snap('light');
  await peak.click();
  await page.mouse.move(2,2);
  await checkHighlight();
  await snap('peakLight');
  await page.keyboard.press('Escape');
  await streak.click();
  await page.mouse.move(2,2);
  await snap('streakLight');
  await page.keyboard.press('Escape');
  for (const preset of ['Celadon','Glacier','Moss','Violet','Sakura']) {
    await page.click('#btn-theme');
    await page.getByText(preset, {exact:true}).click();
    await page.keyboard.press('Escape');
    await page.mouse.move(2,2);
    await page.waitForSelector('html:not(.changing-theme)');
    await snap(preset + 'Light');
  }
  await page.click('#btn-export');
  await page.waitForSelector('#share-preview-img:visible');
  await snap('shareLight');
  await page.keyboard.press('Escape');
  await page.click('#btn-theme');
  await page.locator('.theme-mode-btn').nth(1).click();
  const backgrounds = new Set();
  for (const preset of ['Celadon','Glacier','Moss','Violet','Sakura']) {
    await page.getByText(preset,{ exact:true }).click();
    await page.keyboard.press('Escape');
    await page.waitForSelector('html:not(.changing-theme)');
    await page.mouse.move(2, 2);
    backgrounds.add(await page.evaluate(() => getComputedStyle(document.body).backgroundColor));
    await snap(preset);
    await page.click('#btn-theme');
  }
  await snap('menu');
  await page.locator('.swatch-custom-btn').last().click();
  assert.equal(backgrounds.size, 5);
  const menu = page.locator('#theme-popover');
  assert.ok(await menu.evaluate(el => el.offsetWidth <= 480 && el.scrollWidth === el.clientWidth));
  assert.ok(await menu.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(rect.left + rect.width/2, rect.top + rect.height*0.7));
  }));
  await snap('wheel');
  await page.locator('.cp-hue').click({ position: {x:78, y:8} });
  // Moving Sakura's hue to red preserves the saturation of #ff5cad.
  assert.match(await page.inputValue('.cp-hex'), /^#ff5c5c$/i);
  await page.fill('.cp-hex','#ff69da');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--trace-accent')), '#ff69da');
  await page.keyboard.press('Escape');
  await page.click('#btn-theme');
  await page.getByText('Glacier',{exact:true}).click();
  await page.locator('.user-preset').click();
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--trace-accent')), '#ff69da');
  await page.keyboard.press('Escape');
  await page.click('#btn-export');
  await page.waitForSelector('#share-preview-img:visible');
  assert.ok((await page.getAttribute('#share-preview-img','src')).startsWith('data:image/png'));
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'btn-share-save');
  const originalRange = await page.evaluate(()=>document.querySelector('#chart-inner').__ctx.data.range);
  const previewHeight = height=>page.waitForFunction(h=>document.querySelector('#share-preview-img').naturalHeight===h,height);
  await page.click('button[data-format=year]');
  await previewHeight(800);
  await page.route('**/api/export',route=>route.fulfill({json:{savedPath:'preview.png'}}),{times:1});
  const exporting=page.waitForRequest('**/api/export');
  await page.click('#btn-share-save');
  const png=Buffer.from((await exporting).postDataJSON().pngBase64.split(',')[1],'base64');
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[3200,1600]);
  await page.click('button[data-format=square]');
  await previewHeight(1600);
  const editPanel = id=>page.click('#share-tools [aria-controls="share-'+id+'"]');
  assert.equal(await page.isVisible('#share-editor'),false);
  await editPanel('text');
  const sample={name:'mark.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"><path d="M15 80L100 20L300 60" fill="none" stroke="black" stroke-width="6"/></svg>')};
  await page.setInputFiles('#signature-file',sample);
  await page.waitForSelector('#signature-review:visible');
  await page.click('#signature-cancel');
  assert.equal(fs.existsSync(path.join(homeDir,'signature-user.json')),false);
  await page.setInputFiles('#signature-file',sample);
  await page.click('#signature-apply');
  await page.waitForSelector('#signature-restore:visible');
  await page.click('#share-ink');
  const chooseOption = async (select, value) => {
    await select.locator('..').locator('.cselect-trigger').click();
    await page.locator(`#cselect-menu [data-value="${value}"]`).click();
  };
  await chooseOption(page.locator('#ink-mode'),'fade');
  await page.press('#ink-balance','ArrowRight');
  assert.equal(await page.inputValue('#ink-balance'),'66');
  await page.click('#ink-start');
  await page.click('.ink-quick [aria-label="#000000"]');
  await page.click('#ink-end');
  await page.fill('#ink-picker .cp-hex','#abcdef');
  await page.press('#ink-picker .cp-hex','Enter');
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#ink-controls'),true);
  await page.click('#ink-swap');
  await page.click('#ink-done');
  await page.waitForSelector('#btn-share-save:enabled');
  await page.reload();
  await page.waitForSelector('.pool-chip');
  await page.click('#btn-export');
  await editPanel('text');
  await page.waitForSelector('#signature-restore:visible');
  assert.equal(await page.isChecked('#share-personal'),true);
  await page.click('#share-ink');
  assert.equal(await page.inputValue('#ink-mode'),'fade');
  assert.equal(await page.inputValue('#ink-balance'),'66');
  assert.equal(await page.getAttribute('#ink-start','title'),'#ABCDEF');
  assert.equal(await page.getAttribute('#ink-end','title'),'#000000');
  await page.click('#ink-reset');
  assert.equal(await page.inputValue('#ink-balance'),'65');
  assert.equal(await page.getAttribute('#ink-end','title'),await page.evaluate(()=>
    getComputedStyle(document.documentElement).getPropertyValue('--hm-3').trim().toUpperCase()));
  await page.click('#ink-done');
  const inspectInk = async action => {
    await page.keyboard.press('Escape');
    if (await page.isVisible('#share-modal')) await page.keyboard.press('Escape');
    await page.click('#btn-theme');
    await action();
    await page.waitForSelector('html:not(.changing-theme)');
    await page.keyboard.press('Escape');
    await page.click('#btn-export');
    if (!await page.isVisible('#share-ink')) await editPanel('text');
    await page.click('#share-ink');
    const mode = await page.inputValue('#ink-mode');
    if (mode === 'solid') assert.equal(await page.getAttribute('#ink-start','title'), await page.evaluate(() =>
      document.documentElement.dataset.colorScheme === 'light' ? '#000000' : '#FFFFFF'));
    await page.click('#ink-done');
    return mode;
  };
  assert.equal(await inspectInk(() => page.locator('.theme-mode-btn').last().click()), 'solid');
  assert.equal(await inspectInk(() => page.locator('.theme-mode-btn').nth(1).click()), 'fade');
  assert.equal(await inspectInk(() => page.getByText('Moss',{exact:true}).click()), 'solid');
  assert.equal(await inspectInk(() => page.locator('.user-preset').click()), 'fade');
  assert.equal(await inspectInk(() => page.locator('.theme-reset-btn').click()), 'solid');
  assert.equal(await inspectInk(async () => {
    await page.locator('.theme-mode-btn').nth(1).click();
    await page.locator('.user-preset').click();
  }), 'fade');
  assert.equal(await inspectInk(() => page.getByText('Moss',{exact:true}).click()), 'solid');
  assert.ok(fs.existsSync(path.join(homeDir,'signature-user.json')));
  await page.click('#signature-restore');
  await page.click('#signature-apply');
  await page.waitForSelector('#share-signature:visible');
  assert.equal(fs.existsSync(path.join(homeDir,'signature-user.json')),false);
  await page.fill('#share-signature','@toki');
  await page.check('#share-script');
  await page.click('#share-ink');
  await chooseOption(page.locator('#ink-mode'),'gradient');
  await page.press('#ink-balance','End');
  assert.equal(await page.inputValue('#ink-balance'),'95');
  assert.equal(await page.locator('#ink-ratio').count(),0);
  const strip = await Promise.all(['start','balance','end','swap'].map(id=>page.locator('#ink-'+id).boundingBox()));
  assert.ok(strip.every((box,i)=>!i || box.x >= strip[i-1].x + strip[i-1].width - 1));
  await page.click('#ink-done');
  await page.waitForSelector('#btn-share-save:enabled');
  assert.equal(await page.evaluate(()=>document.querySelector('#chart-inner').__ctx.data.range),originalRange);
  await page.click('button[data-format=classic]');
  await previewHeight(688);
  assert.equal(await page.isChecked('#share-percent'),false);
  await editPanel('style');
  await page.check('#share-percent');
  await editPanel('text');
  await page.fill('#share-title', 'My year in tiles');
  await snap('share');
  const originalCard = await page.getAttribute('#share-preview-img','src');
  await editPanel('design');
  const slots = page.locator('#share-design select');
  assert.equal(await slots.count(),4);
  await chooseOption(slots.first(),'active');
  assert.equal(await slots.nth(1).inputValue(),'total');
  await chooseOption(slots.first(),'total');
  await editPanel('style');
  await chooseOption(page.locator('#share-pattern'),'violet');
  await page.waitForFunction(src=>document.querySelector('#share-preview-img').src!==src,originalCard);
  await chooseOption(page.locator('#share-pattern'),'auto');
  await page.waitForFunction(src=>document.querySelector('#share-preview-img').src===src,originalCard);
  await editPanel('design');
  for (const slot of await slots.all()) await chooseOption(slot,'');
  await editPanel('style');
  assert.equal(await page.isChecked('#share-stats'),false);
  await page.check('#share-stats');
  await page.uncheck('#share-stats');
  await page.uncheck('#share-vendors');
  await page.waitForFunction(() => document.querySelector('#share-preview-img').naturalHeight === 484);
  await snap('shareMinimal');
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#share-editor'),false);
  await page.keyboard.press('Escape');
  await page.evaluate(()=>window.originalTile=document.querySelector('.hm-cell'));
  const originalLabel = await page.innerText('#source-label');
  await page.route('**/api/data*',route=>route.fulfill({status:503,body:'Unavailable'}),{times:1});
  await page.click('#source-btn');
  await page.locator('#source-menu .popover-item').last().click();
  await page.waitForSelector('#read-status:visible');
  assert.equal(await page.innerText('#source-label'),originalLabel);
  assert.equal((await (await page.request.get(server.url+'api/data?filter=1')).json()).prefs.source,'all');
  // Let the first request complete only after All Tools has won.
  const held = Promise.withResolvers();
  await page.route('**/api/data*',route=>held.resolve(route),{times:1});
  await page.click('#source-btn');
  await page.locator('#source-menu .popover-item').last().click();
  const stale = await held.promise;
  await page.click('#source-btn');
  await page.locator('#source-menu .popover-item').first().click();
  await page.waitForSelector('#read-status',{state:'hidden'});
  const finished = page.waitForEvent('requestfinished',request=>request===stale.request());
  await stale.continue();
  await finished;
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  assert.equal(await page.innerText('#source-label'),originalLabel);
  assert.equal(await page.evaluate(()=>document.querySelector('#chart-inner').__ctx.data.source),'all');
  await page.click('#source-btn');
  await page.locator('#source-menu .popover-item').last().click();
  await page.waitForFunction(() => document.querySelectorAll('.pool-chip').length === 1);
  assert.ok(await page.evaluate(()=>window.originalTile===document.querySelector('.hm-cell')));
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.waitForSelector('.pool-chip');
  assert.equal(await page.locator('.pool-chip').count(), 1);
  await page.click('#btn-theme');
  await page.getByText('Violet',{exact:true}).click();
  await page.locator('.user-preset').click();
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--trace-accent')), '#ff69da');
  await page.keyboard.press('Escape');
  const year=new Date().getFullYear();
  for (const years of [[String(year)], [String(year),String(year-1)]]) {
    await page.route('**/api/data*', async route => {
      const response = await route.fetch();
      const data = await response.json();
      await route.fulfill({response, json: {...data, availableYears: years}});
    });
    await page.reload();
    await page.waitForSelector('.pool-chip');
    assert.equal(await page.isVisible('#range-wrap'), true);
    await page.click('#btn-export');
    await page.click('button[data-format=year]');
    await previewHeight(800);
    assert.equal(await page.locator('#share-year,[data-for=share-year]').count(),0);
    assert.equal(await page.innerText('button[data-format=year]'),'Year');
    await page.keyboard.press('Escape');
  }
  await page.click('#source-btn');
  await page.locator('#source-menu .popover-item').first().click();
  await page.waitForFunction(()=>document.querySelectorAll('.pool-chip').length > 1);
  await page.addInitScript(() => {
    window.tokiDesktop = true;
    window.chrome.webview = new EventTarget();
    window.chrome.webview.postMessage = () => {};
  });
  await page.setViewportSize({width:1164,height:680});
  await page.reload();
  await page.waitForSelector('.pool-chip');
  await page.click('#btn-theme');
  await page.getByText('Sakura',{exact:true}).click();
  await page.keyboard.press('Escape');
  await page.mouse.move(1,1);
  await page.waitForSelector('html[data-palette=sakura][data-size="2"]');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.body,'::before').content),'none');
  await snap('desktop');
  const checkDesktop = async (width, height, maximized, expanded) => {
    await page.setViewportSize({width,height});
    await page.evaluate(max => window.chrome.webview.dispatchEvent(
      new MessageEvent('message', {data: max ? 'maximized:1' : 'maximized:0'})
    ), maximized);
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#milestone-strip:visible').count(),expanded ? 1 : 0);
    assert.equal(await page.locator('#milestone-strip').evaluate(el=>el.inert), !expanded);
    assert.equal(await page.locator('.inline-stat:visible').count(),3);
    if (expanded) await checkAlignment();
    const layout = await page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const tile = box('.hm-cell');
      return {
        top: box('.card-header').top - box('#titlebar').bottom,
        bottom: innerHeight - box('#card').bottom,
        square: Math.abs(tile.width - tile.height) < .1,
        expanded: document.querySelector('.deeper').getAttribute('aria-expanded'),
        chartWidth: box('#chart-wrap').width
      };
    });
    console.log('desktop',width,height,layout.expanded,layout.top,layout.bottom);
    assert.deepEqual((await dimensions()).slice(0,2),[height,width]);
    assert.ok(layout.top >= 4 && layout.top <= 26 && layout.bottom >= 4 && layout.bottom <= 32);
    assert.equal(layout.expanded,String(expanded));
    assert.ok(layout.square);
    return layout.chartWidth;
  };
  await page.click('#tab-daily');
  for (const [width,height] of [[740,420],[1040,420],[1040,440],[740,450],[1040,460],[704,470],[1024,492],[860,550],[1164,584],[1050,617],[1164,650],[1050,641],[1164,680]]) {
    await checkDesktop(width,height,false,height >= 680);
    if (height === 420) {
      await page.click('#btn-theme');
      const body = page.locator('#theme-popover .theme-modal-body');
      const fits = () => body.evaluate(el => el.scrollHeight <= el.clientHeight + 1);
      assert.ok(await fits(), 'Both swatch rows must fit without scrolling');
      await page.locator('.swatch-custom-btn').last().click();
      assert.ok(await fits(), 'Color picker must fit without scrolling');
      await page.keyboard.press('Escape');
    }
  }
  for (const [width,height] of [[1536,816],[1920,1040],[2560,1400]]) {
    await checkDesktop(width,height,true,true);
  }
  const wide = await checkDesktop(1440,850,true,true);
  const chartSize=()=>page.evaluate(()=>['#chart-wrap','.chart-svg'].map(s=>document.querySelector(s).getBoundingClientRect().height));
  const baseSize=await chartSize();
  const chartBounds=()=>page.locator('#chart-wrap').boundingBox();
  for (const [width,height] of [[740,705],[1440,850]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(280);
    const before=await chartBounds();
    await page.click('[data-stat=recentModels]');
    await page.waitForSelector('.tooltip.pinned');
    await page.keyboard.press('Escape');
    assert.deepEqual(await chartBounds(),before);
  }
  await page.click('#tab-total');
  await page.click('#range-btn');
  await page.locator('#range-menu button').filter({hasText:/^\d{4}$/}).first().click();
  await page.waitForFunction(()=>/^\d{4}$/.test(document.querySelector('#chart-inner').__ctx.data.range));
  await page.click('#btn-export');
  await page.click('button[data-format=year]');
  await previewHeight(800);
  assert.equal(await page.innerText('button[data-format=year]'),'Year');
  await page.keyboard.press('Escape');
  for(const view of ['total','daily','weekly']){
    await page.click('#tab-'+view);
    await page.waitForTimeout(350);
    assert.deepEqual(await chartSize(),baseSize,view);
  }
  await page.click('#range-btn');
  await page.locator('#range-menu button').first().click();
  await page.waitForFunction(()=>document.querySelector('#chart-inner').__ctx.data.range==='rolling52w');
  await page.locator('.week-bar:visible').last().click();
  assert.equal(await page.locator('.week-bar[data-selected=true]').evaluate(el=>getComputedStyle(el).stroke),'none');
  assert.equal(await page.locator('#chart-inner .day-mark:visible').count(),1);
  await page.locator('[data-stat=recentModels]').first().click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.week-bar[data-selected=true]').count(),1);
  await page.click('#range-btn');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.week-bar[data-selected=true]').count(),1);
  await page.click('#drawer-model');
  await page.waitForSelector('.tooltip.pinned');
  await page.click('#drawer-close');
  assert.equal(await page.locator('.tooltip.pinned').count(),0);
  await page.keyboard.press('Escape');
  await page.click('#tab-daily');
  // The compact desktop breakpoint has different row padding.
  await page.setViewportSize({width:1026,height:698});
  await page.waitForTimeout(300);
  const collapse=await page.evaluate(async()=>{
    const section=document.querySelector('#insights-section');
    const height=section.offsetHeight;
    document.querySelector('.deeper').click();
    let max=0;
    for(let i=0;i<12;i++){
      max=Math.max(max,section.offsetHeight);
      await new Promise(r=>requestAnimationFrame(r));
    }
    return {height,max};
  });
  assert.ok(collapse.max<=collapse.height+1,JSON.stringify(collapse));
  assert.equal(await checkDesktop(1440,850,true,false),wide);
  await checkDesktop(1024,492,false,false);
  await page.click('.customize');
  await page.waitForTimeout(250);
  assert.ok(await page.locator('.metric-editor').evaluate(panel=>{
    const apply=panel.querySelector('.apply').getBoundingClientRect();
    return apply.bottom < panel.getBoundingClientRect().bottom && apply.bottom < innerHeight;
  }));
  await page.keyboard.press('Escape');
  await page.click('#btn-theme');
  await page.locator('.swatch-custom-btn').last().click();
  await page.waitForTimeout(250);
  assert.ok(await page.locator('#theme-popover').evaluate(panel=>{
    const body=panel.querySelector('.theme-modal-body');
    const plus=panel.querySelector('.swatch-custom-btn.active').getBoundingClientRect();
    return body.scrollWidth === body.clientWidth && plus.right+4 <= body.getBoundingClientRect().right &&
      panel.getBoundingClientRect().bottom < innerHeight;
  }));
  await page.keyboard.press('Escape');
  await checkDesktop(1536,816,true,false);
  await page.click('.deeper');
  await checkDesktop(1024,697,false,true);
  await checkDesktop(1024,492,false,false);
  await page.click('.deeper');
  await checkDesktop(1024,492,false,true);
  await checkDesktop(1920,720,true,true);
  await checkDesktop(1366,650,true,true);
  await checkDesktop(724,442,false,true);
  await page.setViewportSize({width:1164,height:650});
  await page.unroute('**/api/data*');
  // A failed transition must not leave a different view/range saved for next launch.
  const savedRange=async()=>{
    const {prefs}=await (await page.request.get(server.url+'api/data?filter=1')).json();
    return [prefs.viewMode,prefs.range];
  };
  const failOnce=()=>page.route('**/api/data*',route=>route.fulfill({status:503,body:'Unavailable'}),{times:1});
  const chooseAll=async()=>{
    await page.click('#range-btn');
    await page.locator('#range-menu button').last().click();
  };
  await failOnce();
  await chooseAll();
  await page.waitForSelector('#read-status:visible');
  assert.deepEqual(await savedRange(),['daily','rolling52w']);
  await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/prefs')),chooseAll()]);
  await page.waitForSelector('.total-line');
  await failOnce();
  await page.click('#tab-weekly');
  await page.waitForSelector('#read-status:visible');
  assert.deepEqual(await savedRange(),['total','all']);
  await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/prefs')),page.click('#tab-daily')]);
  await page.waitForSelector('.hm-cell');
  savePrefs(homeDir,{range:'rolling52w',source:'all'});
  for (const model of ['kimi-k2','qwen3-coder','MiniMax-M2']) {
    fs.writeFileSync(path.join(projects,model+'.jsonl'),JSON.stringify({
      type:'assistant', timestamp:new Date(), requestId:model,
      message:{model,usage:{input_tokens:400,output_tokens:30}},
    }));
  }
  await page.clock.install();
  await page.reload();
  await page.waitForSelector('.pool-more');
  assert.equal(await page.locator('#pool-more').evaluate(el=>getComputedStyle(el,'::after').position),'static');
  assert.equal(await page.locator('.pool-chip').count(),5);
  await page.click('.pool-more');
  await page.click('#pool-menu [data-pool="kimi"]');
  assert.equal(await page.innerText('.pool-more'),'Moonshot AI');
  assert.ok(await page.locator('.card-footer.tiny-share').count());
  assert.equal(await page.locator('[data-stat=totalTokens] .milestone-value').textContent(),'430');
  await page.click('#btn-export');
  await page.waitForSelector('#share-preview-img:visible');
  await editPanel('style');
  assert.equal(await page.isVisible('#share-vendors'),false);
  await editPanel('style');
  assert.equal(await page.locator('#share-preview-img').evaluate(async img=>{
    await img.decode();
    return img.naturalHeight;
  }),594);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'btn-export');
  await page.click('.pool-chip:first-child');
  assert.match(await page.innerText('.pool-more'),/^\+\d+$/);
  assert.equal(await page.locator('.card-footer.tiny-share').count(),0);
  await page.click('#btn-theme');
  await page.locator('.user-preset').click();
  assert.equal(await page.locator('.pattern-choice').count(),0);
  assert.equal(await page.getAttribute('html','data-palette'),'gradient');
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--scene')), 'none');
  await page.keyboard.press('Escape');
  await page.click('.pool-chip:first-child');
  await page.click('#btn-export');
  await page.waitForSelector('#share-preview-img:visible');
  assert.equal(await page.locator('#share-preview-img').evaluate(async img=>{
    await img.decode();
    return img.naturalHeight;
  }),688);
  await editPanel('style');
  assert.equal(await page.isVisible('[data-for="share-pattern"]'),false);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.mouse.move(0,0);
  const refreshed = page.waitForRequest(req=>req.url().includes('/api/data?'));
  await page.clock.fastForward(80000);
  await refreshed;
  await page.click('#source-btn');
  await page.click('.coverage-link');
  await page.waitForSelector('#csv-import:visible');
  const upload = text => page.setInputFiles('#csv-file', {
    name:'example.csv',mimeType:'text/csv',buffer:Buffer.from(text)
  });
  await upload('Date,Model\nwrong,file');
  await page.waitForFunction(()=>document.querySelector('#csv-status').textContent.includes('Check dates'));
  const csv = 'Date,Model,Input Tokens,Output Tokens,Email\n2026-03-01T12:00:00Z,gpt-5,123,10,private@example.com';
  await upload(csv);
  await page.waitForSelector('#csv-save:visible');
  assert.match(await page.innerText('#csv-status'),/133 tokens/);
  assert.equal(fs.existsSync(path.join(homeDir,'imports','csv')),false);
  await page.click('#csv-save');
  await page.waitForFunction(()=>document.querySelector('#csv-status').textContent.includes('saved locally'));
  assert.match(await page.innerText('#coverage-list'), /Imported CSV[^]*?133/);
  await upload(csv);
  await page.waitForFunction(()=>document.querySelector('#csv-status').textContent.includes('Already imported'));
  const imports = path.join(homeDir,'imports','csv');
  assert.equal(fs.readdirSync(imports).length,1);
  assert.ok(!fs.readFileSync(path.join(imports,fs.readdirSync(imports)[0]),'utf8').includes('private@example.com'));
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
  fs.rmSync(homeDir, {recursive:true,force:true});
}
