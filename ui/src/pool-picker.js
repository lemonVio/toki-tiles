import { FAMILIES, groupFor, vendorGroups } from '../../src/core/families.mjs';

// Aggregate filters are non-enumerable views: family sums and exports must
// never count a vendor a second time.
export function prepareVendors(data) {
  for (const [id,scope] of Object.entries(data?.vendorScopes || {})) {
    if(data.poolStats[id]) continue;
    const put=(map,value)=>Object.defineProperty(map,id,{value});
    const sum=map=>vendorGroups[id].reduce((n,key)=>n+(map[key]||0),0);
    put(data.poolStats,scope);
    put(data.stats.pools,scope.totalTokens);
    for (const win of [...data.weeks,...Object.values(data.quota)]) {
      if(win?.pools) put(win.pools,sum(win.pools));
      if(win?.estimatedPools) put(win.estimatedPools,sum(win.estimatedPools));
    }
    data.days.forEach((day,i)=>{
      put(day.p,sum(day.p));
      put(day.pl,scope.levels[i]);
      if(day.estimatedPools) put(day.estimatedPools,sum(day.estimatedPools));
    });
    if (data.allTime) {
      if (data.allTime.pools) put(data.allTime.pools, sum(data.allTime.pools));
      for (const day of data.allTime.days || []) {
        if (day.p) put(day.p, sum(day.p));
      }
    }
  }
  return data;
}

export function rankedVendors(data) {
  const totals=data?.stats?.pools || {};
  const active=Object.keys(totals).filter(k=>totals[k]>0);
  const ids=[...new Set(active.map(k=>data.vendorScopes?.[groupFor[k]]?groupFor[k]:k))];
  return ids.sort((a,b)=>Number(a==='other')-Number(b==='other') || totals[b]-totals[a]);
}

export function shareVendors(totals) {
  const grouped = new Map();
  let total = 0;
  for (const [id, tokens] of Object.entries(totals || {})) {
    if (!(tokens > 0)) continue;
    total += tokens;
    const name = FAMILIES[id]?.vendor;
    if (!name) continue;
    const item = grouped.get(name) || {name, id, tokens:0};
    item.tokens += tokens;
    grouped.set(name,item);
  }
  const top = [...grouped.values()].sort((a,b)=>b.tokens-a.tokens).slice(0,5);
  const other = total - top.reduce((n,v)=>n+v.tokens,0);
  if (other) top.push({name:'Other',id:'other',tokens:other});
  return top.map(({name,id,tokens})=>({name,id:vendorGroups[groupFor[id]]?.[0] || id,fraction:tokens/total}));
}

export function rankedPools(data) {
  return rankedVendors(data);
}

export function createPoolPicker(parent, extra, {labels, colors, totals, total, select, toggle, close}) {
  function el(tag, cls, text='') {
    const node=document.createElement(tag);
    node.className=cls;
    node.textContent=text;
    return node;
  }
  const wrap=el('div','pool-picker');
  const more=el('button','pool-more');
  more.id='pool-more';
  more.setAttribute('aria-controls','pool-menu');
  more.setAttribute('aria-haspopup','menu');
  const menu=el('div','popover-menu hidden');
  menu.id='pool-menu';
  menu.setAttribute('role','menu');
  menu.setAttribute('aria-label','More vendors');
  const rows=[null,...extra].map(id=>{
    const row=el('button','popover-item');
    row.dataset.pool=id || '';
    row.tabIndex=-1;
    row.setAttribute('role','menuitemradio');
    const dot=el('span',id?'pool-dot':'all-dot');
    if(id) dot.style.background=colors[id];
    const share=id?totals[id]/total*100:0;
    const pct=el('span','pool-share',!id?'':share<.1?'<0.1%':share.toFixed(1)+'%');
    row.append(dot, id?labels[id] || id:'All vendors', pct);
    if(id) row.title=totals[id].toLocaleString('en-US')+' tokens';
    row.onclick=ev=>{ev.stopPropagation();select(id);more.focus({preventScroll:true})};
    menu.append(row);
    return row;
  });
  function openMenu(){
    toggle();
    if(menu.classList.contains('hidden')) return;
    menu.style.maxHeight=Math.max(96,more.getBoundingClientRect().top-20)+'px';
    const current=menu.querySelector('[aria-checked=true]') || rows[1];
    current.focus({preventScroll:true});
    menu.scrollTop=Math.max(0,current.offsetTop-menu.clientHeight/2);
  }
  more.onclick=ev=>{ev.stopPropagation();openMenu()};
  wrap.onkeydown=ev=>{
    const open=!menu.classList.contains('hidden');
    if(ev.key==='Escape' && open){
      ev.stopPropagation();close();more.focus();return;
    }
    if(!['ArrowUp','ArrowDown','Home','End'].includes(ev.key)) return;
    ev.preventDefault();ev.stopPropagation();
    if(!open){openMenu();return}
    const i=rows.indexOf(document.activeElement);
    const next=ev.key==='Home'?0:ev.key==='End'?rows.length-1:
      (i+(ev.key==='ArrowDown'?1:-1)+rows.length)%rows.length;
    rows[next].focus();
  };
  wrap.onfocusout=ev=>{
    if(!menu.classList.contains('hidden') && !wrap.contains(ev.relatedTarget)) close();
  };
  wrap.append(more,menu);
  parent.append(wrap);
  return active=>{
    const selected=extra.includes(active);
    more.textContent=selected?labels[active] || active:'+'+extra.length;
    more.classList.toggle('selected',selected);
    more.style.setProperty('--active-dot',selected?colors[active]:'transparent');
    more.setAttribute('aria-label',selected?more.textContent+', change filter':'More vendors');
    for(const row of rows) row.setAttribute('aria-checked',String(row.dataset.pool===(active || '')));
  };
}
