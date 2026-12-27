const surface=document.getElementById('card');
const stripEl=document.getElementById('milestone-strip');
const chartBox=document.getElementById('chart-wrap');
const bottom=make('div','bottom-slot');
const summaryRow=make('div','summary-row');
const deeper=make('button','deeper','Insights');
deeper.setAttribute('aria-controls','insights-section');
surface.append(bottom);
bottom.append(summaryRow,document.getElementById('day-drawer'));
let placement=1, compactPlacement=1;
const options=['Top · Card','Center · Card','Center · Window'];
function arrange(i) {
  placement=i;
  if(i!==2) compactPlacement=i;
  switchMode(i===2?2:1);
  root.dataset.size=String(i);
  [...nav.children].forEach((btn,n)=>btn.setAttribute('aria-pressed',i===n));
  if(i===0) surface.insertBefore(stripEl,bottom);
  else surface.insertBefore(stripEl,chartBox);
  deeper.textContent=i===2?'Collapse ↑':'Insights ↓';
  deeper.setAttribute('aria-expanded',i===2);
}
options.forEach((name,i)=>{
  const btn=make('button','',name);
  btn.onclick=()=>{arrange(i);refreshStudy()};
  nav.append(btn);
});
deeper.onclick=()=>{arrange(placement===2?compactPlacement:2);refreshStudy();deeper.focus({preventScroll:true})};
arrange(location.hash==='#wide'?2:location.hash==='#top'?0:1);
function summarize(m,t){
  const model=m.topModels[0];
  const rhythm=m.codingRhythm;
  const values=[['Top model',model?shortModelName(model.name):t.noData],['Primary tool',m.topSource?.label||t.noData],['Sessions',m.totalSessions||'–']];
  summaryRow.replaceChildren(...values.map(([title,value])=>{
    const item=make('span','summary-item',title);
    item.append(make('strong','',value));
    return item;
  }),deeper);
}
