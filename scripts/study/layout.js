const choices = ['Original','A · Overview','B · Rhythm','C · Focus'];
let mode = Math.max(0, ['original','a','b','c'].indexOf(location.hash.slice(1)||'b'));
let details = false, rank = 0;
const root = document.documentElement;
function make(tag, cls, text) {
  const node = document.createElement(tag);
  node.className = cls;
  if(text != null) node.textContent = text;
  return node;
}
const nav = make('nav','study');
nav.setAttribute('aria-label','Compare layouts');
document.body.prepend(nav);
function refreshStudy() {
  dismissDetail();
  renderMilestonesAndInsights();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    $('metric-rows').animate([{opacity:.36},{opacity:1}],{duration:185});
}
function switchMode(i) {
  mode = i;
  root.dataset.study = String(i);
  [...nav.children].forEach((b,n)=>b.setAttribute('aria-pressed',n===i));
}
choices.forEach((label,i)=>{
  const btn=make('button','',label);
  btn.onclick=()=>{switchMode(i);refreshStudy()};
  nav.append(btn);
});
switchMode(mode);
function present({m,rows,section,monthly,t,f,pct,time,shortModelName}) {
  const head=$('insights-title');
  rows.className='metric-rows';
  if(!mode) return;
  const metrics=Object.fromEntries([...rows.children].map(el=>[el.dataset.stat,el]));
  const groups=[
    ['Model mix','topVendor','topModel','topTool'],
    ['Activity','codingRhythm','peakWeekday','sessions'],
    ['Workspace','cacheHitRate','reasoningEffort','installedSkills']
  ];
  function group([name,...keys]) {
    const col=make('div','group');
    col.append(make('h3','',name),...keys.map(k=>metrics[k]));
    return col;
  }
  function control(label,selected,action) {
    const b=make('button','study-action',label);
    b.setAttribute('aria-pressed',selected);
    b.onclick=()=>{action();refreshStudy();[...head.children].find(x=>x.getAttribute('aria-pressed')==='true')?.focus({preventScroll:true})};
    return b;
  }
  const tabs=(names,current,set)=>{
    head.replaceChildren(...names.map((name,i)=>control(name,i===current,()=>set(i))));
  };
  const rankTabs=()=>tabs(['Models','Vendors','Tools','All metrics'],rank,i=>rank=i);
  if(mode===1 || (mode===2 && details) || (mode===3 && rank===3)){
    if(mode===1) head.replaceChildren();
    else if(mode===3) rankTabs();
    else tabs(['Patterns','All metrics'],1,i=>details=!!i);
    rows.classList.add('groups');
    rows.replaceChildren(...groups.map(group));
    return;
  }
  if(mode===2){
    tabs(['Patterns','All metrics'],0,i=>details=!!i);
    rows.classList.add('patterns');
    const week=[...m.weekdayRanking].sort((a,b)=>a.dow-b.dow);
    const months=[...monthly.keys()];
    const monthName=k=>getMsg().months[Number(k.slice(5))-1];
    function plot(key,name,value,series,labels,readout){
      const btn=metrics[key];
      btn.querySelector('.metric-label').textContent=name;
      btn.querySelector('.metric-val').textContent=value;
      if(!series.length) return btn;
      const chart=make('span','plot');
      const max=Math.max(...series);
      chart.setAttribute('aria-hidden','true');
      // Keep the graph visible while inspecting a bar. Keyboard focus still opens the full breakdown.
      btn.onpointerenter=null;
      const val=btn.querySelector('.metric-val');
      chart.onpointerleave=()=>{val.textContent=value};
      series.forEach((n,i)=>{
        const col=make('span','column');
        col.onpointerenter=()=>{val.textContent=readout(i,n)};
        const mark=make('i',n===max?'highest':'');
        mark.style.height=(max?n/max*100:0)+'%';
        col.append(mark);
        chart.append(col);
      });
      const axis=make('span','axis');
      for(const label of labels) axis.append(make('span','',label));
      btn.append(chart,axis);
      return btn;
    }
    rows.replaceChildren(
      plot('codingRhythm','By hour',m.codingRhythm?'Peak · '+time(m.codingRhythm.peakHour):t.noData,m.codingRhythm?.hours||[],['00','06','12','18','24'],(i,n)=>time(i)+' · '+f(n)),
      plot('peakWeekday','Weekday average',t.weekdays[m.peakWeekday.dow]+' · '+f(m.peakWeekday.avgTokens),week.map(d=>d.avgTokens),week.map(d=>t.weekdaysShort[d.dow]),(i,n)=>t.weekdays[week[i].dow]+' · '+f(n)),
      plot('sessions','Active days',m.activeDays+' days',[...monthly.values()],months.map(k=>monthName(k).slice(0,1)),(i,n)=>monthName(months[i])+' '+months[i].slice(0,4)+' · '+n+(n===1?' day':' days'))
    );
    return;
  }
  rankTabs();
  rows.classList.add('focus-list');
  const list=[m.topModels,m.topVendors,m.topSources][rank];
  const chart=make('div','ranking');
  for(const item of list.slice(0,3)){
    const line=make('div','rank-line');
    const name=make('span','rank-name',rank===0?shortModelName(item.name):item.label||item.name||t.unknown);
    name.title=item.label||item.name||t.unknown;
    const track=make('span','track');
    const fill=make('i','');
    fill.style.width=(100*item.share)+'%';
    track.append(fill);
    line.append(name,track,make('span','',f(item.tokens)),make('span','',pct(item.share)));
    chart.append(line);
  }
  const side=group(groups[2]);
  rows.replaceChildren(chart,side);
}
