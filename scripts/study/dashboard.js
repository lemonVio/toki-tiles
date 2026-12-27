const comparing = location.pathname.endsWith('balance-study.html');
if (comparing) {
  nav.replaceChildren();
  root.classList.add('comparing');
  nav.setAttribute('aria-label','Compare styling');
  for (const [key,label,on,off] of [['glass','Glass','On','Off'],['smaller-time','Type','Smaller hour','Equal']]) {
    const group=make('div','compare-group');
    group.append(make('span','',label));
    for(const value of [true,false]){
      const b=make('button','',value?on:off);
      b.setAttribute('aria-pressed',String(!value));
      b.onclick=ev=>{
        ev.stopPropagation();
        closeAllPopovers();
        root.classList.toggle(key,value);
        for(const option of group.querySelectorAll('button')) option.setAttribute('aria-pressed',String(option===b));
        if(placement!==2 && key==='glass'){arrange(2);refreshStudy()}
      };
      group.append(b);
    }
    nav.append(group);
  }
} else nav.remove();
arrange(comparing || location.hash==='#wide'?2:1);
const defaults=['totalTokens','dailyAvg','rhythm','activeDays','currentStreak','topModel','sessions','cached'];
const labels={
  totalTokens:'Total Tokens', rhythm:'Top Weekday · Peak Hour', peakDay:'Peak Day', dailyAvg:'Daily Average',activeDays:'Active Days',
  currentStreak:'Current Streak',longestStreak:'Longest Streak',sessions:'Sessions',cached:'Cached Input Share',
  topModel:'Top Model',vendor:'Top Vendor',tool:'Primary Tool',hour:'Peak Hour',weekday:'Top Weekday',
  skills:'Installed Skills',input:'Uncached Input',output:'Output Tokens'
};
const storageKey='toki.preview.metrics.v3';
let selected=[...defaults];
try {
  const current=localStorage.getItem(storageKey);
  const saved=JSON.parse(current??localStorage.getItem('toki.preview.metrics.v2')??localStorage.getItem('toki.preview.metrics.v1'));
  if(!comparing&&Array.isArray(saved)&&saved.length===8&&new Set(saved).size===8&&saved.every(k=>Object.hasOwn(labels,k))) {
    // Update the previous default only. Keep customized slots intact.
    const previous = ['totalTokens',saved[1],'dailyAvg',...defaults.slice(3)];
    if(current || !['peakDay','rhythm'].includes(saved[1]) || !saved.every((k,i)=>k===previous[i])) selected=saved;
  }
} catch {}
const editor=make('dialog','metric-editor');
editor.setAttribute('aria-label','Customize metrics');
document.body.append(editor);
editor.onkeydown=e=>e.stopPropagation();
editor.onclick=e=>{e.stopPropagation();if(e.target===editor) editor.close()};
const customize=make('button','icon-btn customize');
customize.title='Customize metrics';
customize.setAttribute('aria-label',customize.title);
customize.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 5h3m4 0h5M2 11h6m4 0h2"/><circle cx="7" cy="5" r="2"/><circle cx="10" cy="11" r="2"/></svg>';
document.getElementById('btn-theme').before(customize);
let draft,slot,displayValues={};
customize.onclick=e=>{
  e.stopPropagation();
  closeAllPopovers();
  dismissDetail();
  draft=[...selected];slot=0;
  repaintEditor();
  editor.showModal();
};
function repaintEditor(){
  const box=make('div','editor-inner');
  function action(label,cls,fn){
    const b=make('button',cls,label);
    b.onclick=fn;
    return b;
  }
  const title=make('div','editor-heading');
  title.append(make('h2','','Customize metrics'),action('Reset','',()=>{draft=[...defaults];repaintEditor()}));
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
  footer.append(action('Cancel','',()=>editor.close()),action('Apply','apply',()=>{
    selected=[...draft];
    if(!comparing) try{localStorage.setItem(storageKey,JSON.stringify(selected))}catch{}
    if(state.focusStat&&!selected.includes(state.focusStat))state.selectedDate=state.focusStat=null;
    editor.close();renderAll();
  }));
  box.append(footer);
  editor.replaceChildren(box);
  if(editor.open) box.querySelector('[aria-pressed=true]').focus({preventScroll:true});
}
function dashboardMetrics(m,t,monthly){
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
  const detail={
    rhythm:{title:'Activity peaks',value:'',hours:rhythm?.hours,
      items:[
        {label:'Top weekday',val:t.weekdays[peak.dow]+' · '+f(peak.avgTokens)+' avg'},
        {label:'Peak hour',val:rhythm?hour+' · '+f(rhythm.hours[rhythm.peakHour]):'No hourly data'}
      ],sub:'Active-day averages · All days, local time'+coverage},
    weekday:{items:m.weekdayRanking.map(d=>({label:t.weekdays[d.dow],val:f(d.avgTokens)})),sub:'Average tokens per active day'},
    activeDays:{months:[...monthly]},hour:{hours:m.codingRhythm?.hours},
    cached:{sub:t.cacheNote},input:{value:exact(m.totalIn)},output:{value:exact(m.totalOut)},
    skills:{skills:true,items:(state.data.stats.skills||[]).map(s=>({label:s.name,val:s.sources.join(' · ')}))}
  };
  for(const [key,list] of [['topModel',m.topModels],['vendor',m.topVendors],['tool',m.topSources]]){
    detail[key]={items:list.slice(0,6).map(v=>({label:v.label||v.name||t.unknown,val:f(v.tokens),share:v.share}))};
  }
  function buildMetric(key,small){
    let b=native.get(key);
    if(!b){
      b=make('button','milestone-cell');
      b.dataset.stat=key;
      const val=make('span','milestone-value',displayValues[key]);
      const caption=make('span','milestone-label',labels[key]);
      if(key==='rhythm' && !small){
        val.replaceChildren(make('span','rhythm-day',t.weekdaysShort[peak.dow]),make('span','rhythm-hour',hour));
        caption.replaceChildren(make('span','','Top Weekday'),make('span','','Peak Hour'));
        b.setAttribute('aria-label','Top weekday: '+t.weekdays[peak.dow]+'. Peak hour across all days: '+(rhythm?hour:'unavailable'));
      }
      b.append(val,caption);
      attachDetail(b,{title:labels[key],value:displayValues[key],...detail[key]},val);
    }
    if(small) b.classList.add('inline-stat');
    if(key!=='rhythm' && displayValues[key].length>8) b.classList.add('long-stat');
    return b;
  }
  stripEl.replaceChildren(...selected.slice(0,5).map(k=>buildMetric(k,false)));
  summaryRow.replaceChildren(...selected.slice(5).map(k=>buildMetric(k,true)),deeper);
  deeper.textContent=placement===2?'Collapse':'Insights';
  deeper.insertAdjacentHTML('beforeend','<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4"><path d="m2 4 4 4 4-4"/></svg>');
  const title=document.getElementById('insights-title');
  if(placement===2){
    title.prepend(make('span','insight-heading','Insights'));
    if(!details){
      const list=document.getElementById('metric-rows');
      const ranking=make('section','model-ranking');
      ranking.append(make('h3','','Model share'));
      for(const model of m.topModels.slice(0,3)){
        const row=make('div','model-line');
        const track=make('span','track');
        const fill=make('i','');
        fill.style.width=(100*model.share)+'%';
        track.append(fill);
        const name=make('span','rank-name',shortModelName(model.name));
        name.title=model.name;
        row.append(name,track,make('span','',(model.share*100).toFixed(1)+'%'));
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
