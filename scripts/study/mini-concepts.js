// Each comparison frame uses its own copy of the demo dashboard.
function composeMini(finish) {
  if (finish !== 'date' && finish !== 'pulse') return;
  const chart = document.getElementById('chart-inner');
  const {data,activePool} = chart.__ctx;
  const days = data.days.filter(day=>!day.future && !day.inactive);
  if (!days.length) return;
  const card = document.getElementById('card');
  if (finish === 'date') {
    const date = new Date(days.at(-1).d + 'T12:00:00');
    const strip = document.createElement('time');
    strip.className='calendar-strip';
    strip.dateTime=days.at(-1).d;
    for (const part of ['month','day','weekday']) {
      const item = document.createElement(part==='day'?'strong':'span');
      item.textContent=date.toLocaleDateString('en-US',{[part]:part==='day'?'numeric':'short'});
      strip.append(item);
    }
    card.append(strip);
    return;
  }
  const samples=days.slice(-14).map(d=>activePool ? d.p?.[activePool] || 0 : d.t || 0);
  const max=Math.max(1,...samples);
  const ns='http://www.w3.org/2000/svg';
  function node(tag,attrs){
    const el=document.createElementNS(ns,tag);
    for(const [key,val] of Object.entries(attrs))el.setAttribute(key,val);
    return el;
  }
  const line=node('svg',{class:'trend',viewBox:'0 0 114 29',role:'img','aria-label':'Daily tokens over the last 14 days'});
  const fill=node('linearGradient',{id:'trend-ink',x1:0,x2:0,y1:0,y2:1});
  for(const [offset,opacity] of [[0,.28],[1,0]])fill.append(node('stop',{offset,'stop-color':'currentColor','stop-opacity':opacity}));
  line.append(fill);
  const points=samples.map((v,i)=>[111-(samples.length-1-i)*8.4,25-21*v/max]);
  // Limit the tangents to stay between adjacent samples, retaining every peak.
  const slopes=points.map(([,y],i)=>y-(points[i-1]?.[1] ?? y));
  const tangent=i=>{
    const a=slopes[i], b=slopes[i+1] || 0;
    return a*b>0 ? (2*a*b/(a+b))/3 : 0;
  };
  let path='M'+points[0].join(',');
  for(let i=1;i<points.length;i++){
    const [x,y]=points[i], [px,py]=points[i-1];
    path+=' C'+[px+2.8,py+tangent(i-1),x-2.8,y-tangent(i),x,y].join(',');
  }
  line.append(node('path',{d:path+' V29 H'+points[0][0]+' Z',fill:'url(#trend-ink)'}),
    node('path',{d:path,fill:'none',stroke:'currentColor','stroke-width':1.45,'stroke-linecap':'round','stroke-linejoin':'round'}),
    node('circle',{cx:111,cy:points.at(-1)[1],r:2.4,fill:'currentColor'}));
  card.append(line);
  const dot=line.querySelector('circle');
  const recent=days.slice(-14);
  function locate(date){
    const point=date?points[recent.findIndex(d=>d.d===date)]:points.at(-1);
    dot.style.display=point?'':'none';
    if(point){
      dot.setAttribute('cx',point[0]);
      dot.setAttribute('cy',point[1]);
    }
  }
  let timer;
  chart.addEventListener('mouseover',ev=>{
    const cell=ev.target.closest('.hm-cell:not(.inactive,.future)');
    if(!cell)return;
    clearTimeout(timer);
    timer=setTimeout(()=>locate(cell.dataset.date),110);
  });
  chart.addEventListener('mouseout',()=>{
    clearTimeout(timer);
    timer=setTimeout(()=>locate(null),100);
  });
}
