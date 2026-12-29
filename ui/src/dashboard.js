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

export function createDashboard({state, getLocaleKey, persistPrefs, dismissDetail, closeAllPopovers, renderAll, renderMilestonesAndInsights, attachDetail}) {
  const root=document.documentElement;
  const stripEl=document.getElementById('milestone-strip');
  const bottom=document.getElementById('bottom-slot');
  const summaryRow=document.getElementById('summary-row');
  const deeper=make('button','deeper','Insights');
  const roomy = window.tokiDesktop && window.chrome?.webview
    ? matchMedia('(min-width: 680px) and (min-height: 680px)') : null;
  let models=false, maximized=false;
  const preferences=new Map();
  let details=false, expanded=roomy?.matches ?? false, collapseTimer;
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

  // A half-pixel origin can make identical bars rasterize to different widths.
  const alignWeekdays=new ResizeObserver(entries=>{
    for(const {target} of entries){
      const first=target.querySelector('i');
      if(!first) continue;
      const step=parseFloat(getComputedStyle(target).getPropertyValue('--step'));
      const x=first.getBoundingClientRect().left-parseFloat(first.style.left||0);
      const shift=Math.round(x/step)*step-x;
      for(const bar of target.querySelectorAll('i')) bar.style.left=shift+'px';
    }
  });

  function present(m,t) {
    const head=document.getElementById('insights-title');
    const rows=document.getElementById('metric-rows');
    const f=formatCompactTokens;
    const time=h=>String(h).padStart(2,'0')+':00';
    rows.className='metric-rows';
    const metrics=Object.fromEntries([...rows.children].map(el=>[el.dataset.stat,el]));
    const DUPE_MAP={
      peakDay:['peakDay'], dailyAvg:['dailyAvg'], longestStreak:['longestStreak'], currentStreak:['currentStreak'],
      sessions:['sessions'], tool:['topTool'], vendor:['topVendor'], topModel:['topModel'],
      cached:['cacheHitRate'], skills:['installedSkills'], hour:['codingRhythm'],
      weekday:['peakWeekday'], rhythm:['codingRhythm','peakWeekday'],
    };
    const hiddenInAll=new Set(selection().slice(0,5).flatMap(k=>DUPE_MAP[k]||[]));
    const groups=[
      ['Model mix','topVendor','topModel','topTool'],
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

    head.replaceChildren();
    for(const [label,value] of [['Patterns',false],['All metrics',true]]){
      const btn=make('button','insight-tab',label);
      btn.setAttribute('aria-pressed',String(details===value));
      btn.onclick=ev=>{
        ev.stopPropagation();
        details=value;
        dismissDetail();
        renderMilestonesAndInsights();
        head.querySelector('[aria-pressed=true]').focus({preventScroll:true});
      };
      head.append(btn);
    }
    if(details){
      rows.classList.add('groups');
      rows.replaceChildren(...groups.map(group).filter(Boolean));
      return;
    }
    rows.classList.add('patterns');
    const week=[...m.weekdayRanking].sort((a,b)=>a.dow-b.dow);
    function plot(key,name,value,series,labels,readout){
      const btn=metrics[key];
      btn.querySelector('.metric-label').textContent=name;
      btn.querySelector('.metric-val').textContent=value;
      if(!series.length) return btn;
      const chart=make('span','plot');
      const max=Math.max(...series);
      chart.setAttribute('aria-hidden','true');
      // Preview in place and let a tap pin the exact value for one column.
      const detail={title:name,value,pin:true};
      btn.classList.remove('preview-only');
      attachDetail(btn,detail,btn.querySelector('.metric-val'));
      const pin=btn.onclick;
      btn.onclick=ev=>{
        const index=ev.target.closest('.column')?.dataset.index ?? null;
        const bar=index!==null;
        if(detail.index!==index && btn.getAttribute('aria-expanded')==='true') dismissDetail();
        detail.index=index;
        const label=key==='codingRhythm'?'Hourly usage':name;
        detail.title=bar?(key==='codingRhythm'?time(index):t.weekdays[week[index].dow]):label;
        detail.value=bar?formatExactTokens(series[index],getLocaleKey())+' tokens':value;
        detail.sub=key==='codingRhythm'?'Hourly usage':'Average per active day';
        pin(ev);
      };
      btn.onpointerenter=null;
      const val=btn.querySelector('.metric-val');
      chart.onpointerleave=()=>{val.textContent=value};
      series.forEach((n,i)=>{
        const col=make('span','column');
        col.dataset.index=i;
        col.onpointerenter=()=>{val.textContent=readout(i,n)};
        const mark=make('i',n===max?'highest':'');
        mark.style.height=(max?n/max*100:0)+'%';
        col.append(mark);
        chart.append(col);
      });
      const axis=make('span','axis');
      for(const label of labels) axis.append(make('span','',label));
      btn.append(chart,axis);
      if(key==='peakWeekday') alignWeekdays.observe(chart);
      return btn;
    }
    rows.replaceChildren(
      plot('codingRhythm','By hour',m.codingRhythm?'Peak · '+time(m.codingRhythm.peakHour):t.noData,m.codingRhythm?.hours||[],['00','06','12','18','24'],(i,n)=>time(i)+' · '+f(n)),
      plot('peakWeekday','Weekday average',t.weekdays[m.peakWeekday.dow]+' · '+f(m.peakWeekday.avgTokens),week.map(d=>d.avgTokens),week.map(d=>t.weekdaysShort[d.dow]),(i,n)=>t.weekdays[week[i].dow]+' · '+f(n)),
    );
  }

  function render(m,t,monthly){
    alignWeekdays.disconnect();
    const selected=selection();
    customize.disabled=false;
    bottom.classList.remove('hidden');
    const section=document.getElementById('insights-section');
    section.setAttribute('aria-hidden', String(!expanded));
    section.inert=!expanded;
    if(expanded){
      clearTimeout(collapseTimer);
      present(m,t);
    } else {
      clearTimeout(collapseTimer);
      collapseTimer=setTimeout(()=>{if(!expanded) document.getElementById('metric-rows').replaceChildren();},230);
    }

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
    const busiest=[...monthly].sort((a,b)=>b[1]-a[1])[0];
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
        sub:busiest ? 'Most active · '+peakMonth+' · '+busiest[1]+' days' : ''},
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
    summaryRow.replaceChildren(...selected.slice(5).map(k=>buildMetric(k,true)),deeper);
    deeper.textContent=expanded?'Collapse':'Insights';
    deeper.setAttribute('aria-expanded',String(expanded));
    deeper.insertAdjacentHTML('beforeend','<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4"><path d="m2 4 4 4 4-4"/></svg>');
    const title=document.getElementById('insights-title');
    if(expanded){
      title.prepend(make('span','insight-heading','Insights'));
      if(!details){
        const list=document.getElementById('metric-rows');
        const ranking=make('section','model-ranking');
        const tabs=make('h3','mix-tabs');
        for(const [label,showModels] of [['Recent',false],['Models',true]]){
          const tab=make('button','mix-tab',label);
          tab.setAttribute('aria-pressed',String(models===showModels));
          tab.onclick=()=>{
            dismissDetail();
            if(models===showModels) return;
            models=showModels;
            renderMilestonesAndInsights();
            list.querySelector('.mix-tab[aria-pressed=true]').focus({preventScroll:true});
          };
          tabs.append(tab);
        }
        ranking.append(tabs);
        const entries=models?m.topModels.slice(0,3):[];
        if(!models){
          // End at the selected period's last elapsed day, including zero-usage days.
          const days=state.data.days.filter(day=>day?.d && !day.future && !day.inactive);
          const date=d=>new Date(d+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'});
          for(let end=days.length;end>0 && entries.length<3;end-=7){
            const span=days.slice(Math.max(0,end-7),end);
            const first=span[0].d,last=span.at(-1).d;
            const tokens=span.reduce((sum,day)=>sum+((state.activePool?day.p?.[state.activePool]:day.t)||0),0);
            entries.push({name:first===last?date(first):date(first)+' \u2013 '+date(last),tokens,
              period:first+' \u2013 '+last});
          }
        }
        const max=Math.max(1,...entries.map(e=>e.tokens));
        if(!entries.length) ranking.append(make('span','missing-hours',t.noData));
        for(const entry of entries){
          const row=make('button','model-line');
          const track=make('span','track');
          const fill=make('i','');
          fill.style.width=(100*entry.tokens/max)+'%';
          track.append(fill);
          const name=make('span','rank-name',models?shortModelName(entry.name):entry.name);
          row.append(name,track,make('span','',f(entry.tokens)));
          const sub=models?(100*entry.share).toFixed(1)+'% of usage':entry.period;
          attachDetail(row,{title:entry.name,value:exact(entry.tokens)+' tokens',sub,pin:true},tabs);
          ranking.append(row);
        }
        const weekday=list.querySelector('[data-stat="peakWeekday"]');
        const hourly=list.querySelector('[data-stat="codingRhythm"]');
        weekday.querySelector('.metric-label').textContent='Weekday average';
        hourly.querySelector('.metric-label').textContent='Hourly usage';
        if(!rhythm) hourly.append(make('span','missing-hours','No hourly records'));
        list.replaceChildren(ranking,weekday,hourly);
      }
    }
  }

  function reset() {
    alignWeekdays.disconnect();
    customize.disabled=true;
    bottom.classList.add('hidden');
    if(editor.open) editor.close();
  }
  reset();
  return {render,reset,editor,setMaximized(value){maximized=value;followWindow();}};
}
