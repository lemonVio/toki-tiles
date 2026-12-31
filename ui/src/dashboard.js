import { matchesFilter } from '../../src/core/families.mjs';
import { defaults, labels, validMetrics } from '../../src/core/display-metrics.mjs';
import { formatCompactTokens, formatExactTokens, shortModelName } from './i18n.js';

function make(tag, cls, text) {
  const node = document.createElement(tag);
  node.className = cls;
  if(text != null) node.textContent = text;
  return node;
}

export function anchorPanel(panel, button) {
  const r = button.getBoundingClientRect();
  const top = Math.min(r.bottom + 9, Math.max(8, innerHeight - 350));
  panel.style.top = top + 'px';
  panel.style.right = Math.max(10, Math.min(innerWidth - r.right, innerWidth - panel.offsetWidth - 10)) + 'px';
  panel.style.maxHeight = (innerHeight - top - 10) + 'px';
}

function attachRimLight(chart) {
  const rim = make('span', 'glass-rim');
  chart.prepend(rim);
  // Let the entry glint settle once, even when moving across many dates.
  let settle;
  chart.addEventListener('pointerenter', event => {
    if (event.pointerType !== 'mouse') return;
    rim.classList.add('entering');
    settle = setTimeout(() => rim.classList.remove('entering'), 320);
  });
  chart.addEventListener('pointerleave', () => {
    clearTimeout(settle);
    rim.classList.remove('entering');
  });
  let frame, x, y;
  chart.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse') return;
    x = event.clientX;
    y = event.clientY;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      // The media query hides the reflection for reduced motion or transparency.
      if (!rim.getClientRects().length) return;
      const box = chart.getBoundingClientRect();
      rim.style.backgroundPosition = `calc(${x - box.left}px - 15rem) calc(${y - box.top}px - 12rem)`;
    });
  });
}

export function createDashboard({state, getLocaleKey, persistPrefs, dismissDetail, closeAllPopovers, renderAll, renderMilestonesAndInsights, attachDetail}) {
  const root=document.documentElement;
  attachRimLight(document.getElementById('chart-wrap'));
  const stripEl=document.getElementById('milestone-strip');
  const bottom=document.getElementById('bottom-slot');
  const summaryRow=document.getElementById('summary-row');
  const deeper=make('button','deeper','Insights');
  const roomy = window.tokiDesktop && window.chrome?.webview
    ? matchMedia('(min-width: 680px) and (min-height: 680px)') : null;
  let maximized=false;
  const preferences=new Map();
  let expanded=roomy?.matches ?? false, collapseTimer, openingTimer;
  const selection=()=>validMetrics(state.prefs.metrics)?state.prefs.metrics:defaults;
  root.dataset.size=expanded?'2':'1';
  // Follow available space until the user chooses a layout. Only a click resizes the native window.
  function followWindow() {
    const next=preferences.get(maximized) ?? (roomy?.matches || (maximized && innerHeight >= 600));
    if(next===expanded) return;
    expanded=next;
    root.dataset.size=expanded?'2':'1';
    if(state.data) renderMilestonesAndInsights();
  }
  roomy?.addEventListener('change',followWindow);
  deeper.setAttribute('aria-controls','insights-section');
  deeper.onclick=ev=>{
    ev.stopPropagation();
    closeAllPopovers();
    dismissDetail();
    expanded=!expanded;
    preferences.set(maximized,expanded);
    root.dataset.size=expanded?'2':'1';
    clearTimeout(openingTimer);
    // The host grows over several frames. Wait before applying the short-screen fallback.
    root.classList.toggle('opening-insights',Boolean(roomy && expanded && !maximized && innerHeight<=590 &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches));
    if(root.classList.contains('opening-insights')){
      openingTimer=setTimeout(()=>root.classList.remove('opening-insights'),240);
    }
    if(window.tokiDesktop && !maximized) window.chrome?.webview?.postMessage(expanded?'expandInsights':'collapseInsights');
    renderMilestonesAndInsights();
    deeper.focus({preventScroll:true});
  };

  const editor=make('dialog','metric-editor');
  editor.setAttribute('aria-label','Customize metrics');
  document.body.append(editor);
  editor.onkeydown=e=>e.stopPropagation();
  editor.onclick=e=>{e.stopPropagation();if(e.target===editor) editor.close()};
  const customize=make('button','icon-btn customize');
  const positionEditor=()=>{ if(editor.open) anchorPanel(editor,customize); };
  window.addEventListener('resize',positionEditor);
  customize.setAttribute('aria-haspopup','dialog');
  customize.title='Customize metrics';
  customize.setAttribute('aria-label',customize.title);
  customize.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 5h3m4 0h5M2 11h6m4 0h2"/><circle cx="7" cy="5" r="2"/><circle cx="10" cy="11" r="2"/></svg>';
  document.getElementById('btn-theme').before(customize);
  let draft,slot,displayValues={};
  customize.onclick=e=>{
    e.stopPropagation();
    closeAllPopovers();
    dismissDetail();
    draft=[...selection()];slot=0;
    repaintEditor();
    editor.showModal();
    positionEditor();
  };
  function repaintEditor(){
    const box=make('div','editor-inner');
    function action(label,cls,fn){
      const b=make('button',cls,label);
      b.onclick=fn;
      return b;
    }
    const title=make('div','editor-heading');
    const headActions=make('div','editor-heading-actions');
    const closeBtn=action('','btn modal-close',()=>editor.close());
    closeBtn.setAttribute('aria-label','Close');
    closeBtn.innerHTML='<svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3L3 13"/></svg>';
    headActions.append(action('Reset','btn',()=>{draft=[...defaults];repaintEditor()}),closeBtn);
    title.append(make('h2','','Customize metrics'),headActions);
    box.append(title);
    for(const [start,end,label] of [[0,5,'Highlights'],[5,8,'Summary']]){
      box.append(make('h3','',label));
      const row=make('div','slots');
      for(let i=start;i<end;i++){
        const key=draft[i];
        const b=action('','slot',()=>{slot=i;repaintEditor()});
        b.setAttribute('aria-pressed',i===slot);
        b.append(make('strong','',displayValues[key]),make('span','',labels[key]));
        b.title=labels[key]+' · '+displayValues[key];
        row.append(b);
      }
      box.append(row);
    }
    box.append(make('h3','','Replace '+labels[draft[slot]]+' with'));
    const choices=make('div','alternatives');
    for(const key of Object.keys(labels)){
      if(draft.includes(key)) continue;
      const b=action('','alternative',()=>{draft[slot]=key;repaintEditor()});
      b.append(make('span','',labels[key]),make('strong','',displayValues[key]));
      choices.append(b);
    }
    box.append(choices);
    const footer=make('div','editor-footer');
    footer.append(action('Cancel','btn',()=>editor.close()),action('Apply','btn primary apply',()=>{
      persistPrefs({metrics:[...draft]});
      if(state.focusStat&&!draft.includes(state.focusStat))state.selectedDate=state.focusStat=null;
      editor.close();renderAll();
    }));
    box.append(footer);
    editor.replaceChildren(box);
    if(editor.open) box.querySelector('[aria-pressed=true]').focus({preventScroll:true});
  }

  function present(metrics) {
    const rows=document.getElementById('metric-rows');
    const breakdown=make('div','metric-rows groups');
    const DUPE_MAP={
      peakDay:['peakDay'], dailyAvg:['dailyAvg'], longestStreak:['longestStreak'], currentStreak:['currentStreak'],
      sessions:['sessions'], tool:['topTool'], vendor:['topVendor'], topModel:['topModel'],
      cached:['cacheHitRate'], skills:['installedSkills'], hour:['codingRhythm'],
      weekday:['peakWeekday'], rhythm:['codingRhythm','peakWeekday'],
    };
    const hiddenInAll=new Set(selection().slice(0,5).flatMap(k=>DUPE_MAP[k]||[]));
    const groups=[
      ['Model mix','topVendor','topModel','recentModels','topTool'],
      ['Activity','peakDay','dailyAvg','longestStreak','currentStreak','codingRhythm','peakWeekday','sessions'],
      ['Workspace','cacheHitRate','reasoningEffort','installedSkills']
    ];
    function group([name,...keys]) {
      const visible=keys.filter(k=>metrics[k]&&!hiddenInAll.has(k));
      if(!visible.length) return null;
      const col=make('div','group');
      col.append(make('h3','',name),...visible.map(k=>metrics[k]));
      return col;
    }

    breakdown.append(...groups.map(group).filter(Boolean));
    rows.replaceChildren(breakdown);
  }

  function render(m,t,monthly,metrics){
    const selected=selection();
    customize.disabled=false;
    bottom.classList.remove('hidden');
    const section=document.getElementById('insights-section');
    section.setAttribute('aria-hidden', String(!expanded));
    section.inert=!expanded;
    clearTimeout(collapseTimer);
    if(!expanded) collapseTimer=setTimeout(()=>{
      if(!expanded) document.getElementById('metric-rows').replaceChildren();
    },230);

    const native=new Map([...stripEl.children].map(b=>[b.dataset.stat,b]));
    const f=formatCompactTokens;
    const exact=n=>formatExactTokens(n,getLocaleKey());
    const model=m.topModels[0];
    const peak=m.peakWeekday;
    const rhythm=m.codingRhythm;
    const hour=rhythm?String(rhythm.peakHour).padStart(2,'0')+':00':'–';
    const timed=rhythm?.hours.reduce((sum,n)=>sum+n,0) || 0;
    const timedPct=100*timed/m.totalTokens;
    const coverage=timed && timed<m.totalTokens ? ' · '+(timedPct<.1?'<0.1':timedPct>=99.95?'>99.9':timedPct.toFixed(1))+'% timed':'';
    displayValues={
      ...Object.fromEntries([...native].map(([k,b])=>[k,b.querySelector('.milestone-value').textContent])),
      activeDays:m.activeDays+'d',sessions:m.totalSessions?exact(m.totalSessions):'–',
      cached:m.cacheHitRate==null?'–':(100*m.cacheHitRate).toFixed(1)+'%',
      topModel:model?shortModelName(model.name):'–',vendor:m.topVendor?.name||'–',
      tool:m.topSource?.label||'–',hour,
      rhythm:t.weekdaysShort[peak.dow]+' · '+hour,
      weekday:t.weekdays[m.peakWeekday.dow],skills:exact(state.data.stats.installedSkills),
      input:f(m.totalIn),output:f(m.totalOut)
    };
    const dayCount=state.data.days.filter(day=>day?.d && !day.future && !day.inactive).length;
    const busiest=[...monthly].sort((a,b)=>b[1].days-a[1].days)[0];
    const peakMonth=busiest && new Date(busiest[0]+'-01T12:00:00').toLocaleDateString('en-US',{month:'short',year:'numeric'});
    const detail={
      rhythm:{title:'Activity peaks',value:'',hours:rhythm?.hours,
        items:[
          {label:'Peak weekday',val:t.weekdays[peak.dow]+' · '+f(peak.avgTokens)+' avg'},
          {label:'Peak hour',val:rhythm?hour+' · '+f(rhythm.hours[rhythm.peakHour]):'No hourly data'}
        ],sub:'Active-day averages · All days, local time'+coverage},
      weekday:{items:m.weekdayRanking.map(d=>({label:t.weekdays[d.dow],val:f(d.avgTokens)})),sub:'Average tokens per active day'},
      activeDays:{title:'Activity by month', value:Math.round(100*m.activeDays/Math.max(1,dayCount))+'% active',
        months:[...monthly], pin:true,
        sub:busiest ? 'Most active · '+peakMonth+' · '+busiest[1].days+' days' : ''},
      hour:{hours:m.codingRhythm?.hours},
      cached:{sub:t.cacheNote},input:{value:exact(m.totalIn)},output:{value:exact(m.totalOut)},
      skills:{skills:true,items:(state.data.stats.skills||[]).map(s=>({label:s.name,val:s.sources.join(' · ')}))}
    };
    for(const [key,list] of [['topModel',m.topModels],['vendor',m.topVendors],['tool',m.topSources]]){
      detail[key]={pin:key==='topModel',items:list.slice(0,6).map(v=>({label:v.label||v.name||t.unknown,val:key==='topModel'?exact(v.tokens):f(v.tokens),share:v.share}))};
    }
    function buildMetric(key,small){
      let b=native.get(key);
      if(!b){
        b=make('button','milestone-cell');
        b.dataset.stat=key;
        const val=make('span','milestone-value',displayValues[key]);
        const caption=make('span','milestone-label',labels[key]);
        if(key==='rhythm') b.setAttribute('aria-label','Peak weekday: '+t.weekdays[peak.dow]+'. Peak hour across all days: '+(rhythm?hour:'unavailable'));
        b.append(val,caption);
        attachDetail(b,{title:labels[key],value:displayValues[key],...detail[key]},val);
      }
      if(small) b.classList.replace('milestone-cell','inline-stat');
      if(key!=='rhythm' && displayValues[key].length>8) b.classList.add('long-stat');
      return b;
    }
    stripEl.replaceChildren(...selected.slice(0,5).map(k=>buildMetric(k,false)));
    stripEl.inert=!expanded;
    summaryRow.replaceChildren(...selected.slice(5).map(k=>buildMetric(k,true)),deeper);
    deeper.textContent=expanded?'Collapse':'Insights';
    deeper.setAttribute('aria-expanded',String(expanded));
    deeper.insertAdjacentHTML('beforeend','<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4"><path d="m2 4 4 4 4-4"/></svg>');
    const title=document.getElementById('insights-title');
    if(expanded){
      title.replaceChildren(make('span','insight-heading','Insights'));
      const recent=new Map();
      for(const day of state.data.days){
        if(!day.d || day.inactive || day.future) continue;
        for(const model of state.data.dayDetails?.[day.d]?.models || []){
          if(!model.tokens || (state.activePool && !matchesFilter(model.pool,state.activePool))) continue;
          const entry=recent.get(model.name) || {name:model.name,tokens:0};
          entry.tokens+=model.tokens;
          entry.last=day.d;
          entry.lastTokens=model.tokens;
          recent.set(model.name,entry);
        }
      }
      const entries=[...recent.values()].sort((a,b)=>b.last.localeCompare(a.last)||b.lastTokens-a.lastTokens).slice(0,3);
      const row=make('button','metric-row');
      row.dataset.stat='recentModels';
      const value=make('span','metric-val',entries.length?shortModelName(entries[0].name):t.noData);
      row.append(make('span','metric-label','Recent models'),value);
      row.disabled=!entries.length;
      attachDetail(row,{
        title:'Recent models',pin:true,sub:'Last used date and total tokens in selected range',
        items:entries.map(e=>({label:e.name,val:e.last+' / '+exact(e.tokens)}))
      },value);
      present({...metrics,recentModels:row});
    }
  }

  function reset() {
    customize.disabled=true;
    bottom.classList.add('hidden');
    if(editor.open) editor.close();
  }
  reset();
  return {render,reset,editor,setMaximized(value){maximized=value;followWindow();}};
}
