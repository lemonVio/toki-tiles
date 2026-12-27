// Static study prints, rendered once at double size. No animation loop.
const inks={
  glacier:['070f20','1b57cb','63edff','dedcff','eff8ff'],
  github:['051b1a','008888','bdff75','90fffa','f3fbef'],
  amber:['21101c','cd4130','ffbc4c','fff4da','fff7ec'],
  violet:['130e29','6637bf','e69bff','87eaff','f6f3ff'],
  sakura:['210e23','bd276a','ff9cac','cfc2ff','fff5fa']
};
function printArt(canvas,key,light,mode){
  const [night,mid,hot,edge,paper]=inks[key].map(h=>h.match(/../g).map(v=>parseInt(v,16)));
  const w=canvas.width=736,h=canvas.height=280;
  const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(w,h);
  const {exp,sin,cos,atan2,sqrt}=Math;
  const bell=v=>exp(-v*v);
  const [tilt,bend,phase]=({glacier:[-32,33,0],github:[24,31,1],amber:[-46,19,2],violet:[26,13,4],sakura:[-29,21,5]})[key];
  let seed=272;
  for(let i=0;i<w*h;i++){
    const x=(i%w)/2,y=Math.floor(i/w)/2,t=y/140;
    let a,b,c;
    if(mode==='folio'){
      // Cut a single ink disc into the lower edge of the sheet.
      const d=sqrt((x-59)**2+(y-213)**2);
      const plate=1/(1+exp((d-116)*2));
      const grain=(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296-.5;
      const tooth=.5+.5*sin(3.3*d+.35*grain);
      for(let j=0;j<3;j++){
        const base=light ? [250,246,236][j] : [28,26,26][j];
        const paperTone=base*.78+.22*(light?paper:night)[j];
        const pigment=light ? mid[j]*.42+hot[j]*.58 : mid[j]*.66+hot[j]*.34;
        const z=paperTone+(pigment-paperTone)*plate*(.63+.07*tooth+.14*grain);
        pixels.data[4*i+j]=z+grain*13;
      }
      pixels.data[4*i+3]=255;
      continue;
    }else if(mode==='silk'){
      // Let the fold open away from the figures, then taper into the margin.
      const q=t-.5;
      const u=x-127+tilt*q+q*q*230+bend*sin(t*5+phase)*q;
      const width=6+29*bell((q+.3*sin(phase+1))/.24);
      const v=u+width*(.88+.4*sin(7*t+phase));
      const k=.38+.62*cos(t*4.2+phase)**2;
      const fold=bell((u+width*.55)/width);
      a=.39*fold+.18*bell((u+8)/58)+.28*bell((x+12)/52);
      b=k*(.44*bell(u/(u<0?width*.56:4))+.21*bell(v/11)+.1*fold);
      c=k*(.41*bell(u/1.15)+.15*bell(v/2.3)+.16*bell(u/10));
      const quiet=(1-.97*bell((y-73)/58)*bell((x-52)/72))*(1-.98/(1+exp((144-x)/5)));
      a*=quiet;b*=quiet;c*=quiet;
    }else{
      const dx=x-318,dy=y-68,r=sqrt(dx*dx+dy*dy),d=r-85,theta=atan2(dy,dx);
      const k=(.5+.5*cos(2*theta-1.07))**3;
      a=.45*bell((d+8)/31)+.18*bell((x-349)/89);
      b=(.12+.88*k)*bell((d+6)/12)+.18*bell((d-7)/18);
      c=(.15+.74*k)*bell(d/1.15)+.27*k*bell((d+2)/4);
      const fade=.78/(1+exp((223-x)/4));
      a*=fade;b*=fade;c*=fade;
    }
    const grain=((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296-.5)*(6+15*a);
    for(let j=0;j<3;j++){
      let z=light?paper[j]:night[j];
      z+=(mid[j]-z)*a*(light ? .65 : 1);
      z+=(hot[j]-z)*b;
      z+=((light?255:edge[j])-z)*c;
      pixels.data[4*i+j]=z+grain;
    }
    pixels.data[4*i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
}
function applyArt(f,mode){
  const doc=f.contentDocument,root=doc?.documentElement;
  if(!doc?.querySelector('.hm-cell'))return;
  root.dataset.edition=mode;
  if(!['silk','orbit','folio'].includes(mode))return;
  const card=doc.getElementById('card');
  if(!doc.getElementById('print-style')){
    const style=doc.createElement('style');style.id='print-style';
    style.textContent=`
    .print-layer{display:none;position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:-2}
    @media (forced-colors:none) {
      html.mini[data-edition]:not(.mini-editing):is([data-edition=silk],[data-edition=orbit],[data-edition=folio]){
        #card::before{display:none}
        .mini-summary::before{opacity:.32}
        #mini-total span{font-family:"Segoe UI",sans-serif;font-size:.47em;font-weight:550}
        #mini-label[data-short]{letter-spacing:.08em;font-size:10px;text-transform:uppercase;font-weight:600}
        &[data-edition=silk]{
          .silk{display:block}
          #mini-total{font-family:Georgia,serif;font-weight:400;letter-spacing:-.045em;font-variant-numeric:lining-nums tabular-nums}
          #mini-total:not([data-medium],[data-long]){font-size:43px}
        }
        &[data-edition=folio]{
          .folio{display:block}
          #card::after,.mini-summary::before{display:none}
          #mini-total{font-family:Georgia,serif;letter-spacing:-.055em;font-weight:400;margin-top:1px;font-variant-numeric:lining-nums}
          #mini-total:not([data-medium],[data-long]){font-size:45px}
          #mini-total span{font:italic .59em Georgia;color:inherit}
          #mini-label[data-short]{font:italic 16px Georgia;letter-spacing:-.025em;text-transform:none}
          .hm-cell:not(.future,.inactive){rx:1px;ry:1px}
          .chart-wrap{filter:saturate(.74)}
          #mini-secondary{font-size:11px}
          #mini-sub{color:var(--trace-fg)}
          #mini-week{font-weight:650}
        }
        &[data-edition=orbit]{
          .orbit{display:block}
          #card{grid-template-columns:minmax(0,1fr) 112px;padding-inline:17px 21px}
          .mini-summary,.mini-dates{grid-area:1/2}
          .chart-wrap{grid-area:1/1}
          #mini-primary{text-align:right}
          #mini-secondary{justify-content:flex-end}
          .mini-dates{justify-content:flex-start}
          #mini-range{left:auto;right:0}
          #mini-total{font-weight:420}
          .mini-summary::before{display:none}
        }
      }
    }`;
    doc.head.append(style);
  }
  if(card.querySelector('.'+mode))return;
  const canvas=doc.createElement('canvas');canvas.className='print-layer '+mode;
  canvas.setAttribute('aria-hidden','true');
  printArt(canvas,f.closest('article').id,f.title.endsWith('light'),mode);
  card.append(canvas);
}
