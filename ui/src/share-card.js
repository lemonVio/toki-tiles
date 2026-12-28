import { normalizeInk } from '../../src/core/signature-ink.mjs';
import { vendorLabel } from '../../src/core/families.mjs';
import { formatCompactTokens, formatShortDate } from './i18n.js';
import { getMonthMarkers } from './heatmap.js';
import { shareVendors } from './pool-picker.js';
import { resolveSharePalette, mixHex } from './themes.js';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

// Theme-adaptive F1 (顺势叠瓦) brand emblem for Share Card headers.
function drawBrandMark(ctx, x, y, size, palette, light) {
  const s = size / 56;
  const ox = x - 6 * s;
  const oy = y - 6 * s;
  const strokeRim = light ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.22)';
  const strokeMid = light ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.34)';
  const strokeHero = light ? 'rgba(255,255,255,0.58)' : 'rgba(255,255,255,0.62)';
  const shadowCol = light ? 'rgba(0,0,0,0.12)' : 'rgba(0,0,0,0.42)';

  ctx.save();
  // Back tile
  roundRect(ctx, ox + 6 * s, oy + 32 * s, 24 * s, 24 * s, 6.5 * s);
  ctx.fillStyle = palette.levels[1];
  ctx.fill();
  ctx.lineWidth = Math.max(0.6, 1.1 * s);
  ctx.strokeStyle = strokeRim;
  ctx.stroke();

  // Mid tile
  const midGrad = ctx.createLinearGradient(ox + 17.5 * s, oy + 19 * s, ox + 44.5 * s, oy + 46 * s);
  midGrad.addColorStop(0, palette.levels[3]);
  midGrad.addColorStop(1, palette.levels[2]);
  ctx.shadowColor = shadowCol;
  ctx.shadowBlur = 5;
  ctx.shadowOffsetX = -1;
  ctx.shadowOffsetY = 2;
  roundRect(ctx, ox + 17.5 * s, oy + 19 * s, 27 * s, 27 * s, 7.4 * s);
  ctx.fillStyle = midGrad;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = strokeMid;
  ctx.stroke();

  // Front hero tile
  const heroGrad = ctx.createLinearGradient(ox + 29 * s, oy + 6 * s, ox + 58 * s, oy + 35 * s);
  if (light) {
    heroGrad.addColorStop(0, palette.levels[4]);
    heroGrad.addColorStop(1, palette.levels[3]);
  } else {
    heroGrad.addColorStop(0, mixHex(palette.levels[4], '#ffffff', 0.72));
    heroGrad.addColorStop(1, palette.levels[4]);
  }
  ctx.shadowColor = shadowCol;
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = -1;
  ctx.shadowOffsetY = 2.5;
  roundRect(ctx, ox + 29 * s, oy + 6 * s, 29 * s, 29 * s, 8 * s);
  ctx.fillStyle = heroGrad;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.lineWidth = Math.max(0.7, 1.2 * s);
  ctx.strokeStyle = strokeHero;
  ctx.stroke();
  ctx.restore();
}

// Keep petals in the spaces between columns and outside the heatmap.
function paintPetals(ctx, light, w, h) {
  const path=new Path2D('M0 15 C-4 10 -15 -3 -5 -15 Q-2 -14 0 -10 Q3 -14 6 -14 C14 -2 7 11 0 15Z');
  const petals=[
    [.27,32,-.9,.86],[.31,54,.85,.49],[.48,81,1.18,.86],
    [.73,30,.44,.56],[.96,120,-.7,.75],[.025,h*.43,1.08,.72],
    [.977,h*.61,-.74,1.07],[.035,h-36,.63,.69],
    [.39,h-26,1.12,.64],[.78,h-27,-.82,.49],[.925,h-30,.87,.96]
  ];
  for(const [x,y,angle,size] of petals){
    ctx.save();
    ctx.translate(x*w,y);
    ctx.rotate(angle);
    ctx.scale(size,size);
    const tint=ctx.createLinearGradient(-7,-12,5,15);
    tint.addColorStop(0,light?'#e84e8d':'#ff9fca');
    tint.addColorStop(1,light?'#a481ee':'#bf9bff');
    ctx.globalAlpha=light ? .21 : .24;
    ctx.fillStyle=tint;
    ctx.fill(path);
    ctx.restore();
  }
}

// Place stars in the margins and scale both axes equally for every export shape.
function paintStars(ctx,light,w,h) {
  const star=new Path2D('M0-9Q1.65-1.65 9 0Q1.65 1.65 0 9Q-1.65 1.65-9 0Q-1.65-1.65 0-9Z');
  ctx.save();
  ctx.fillStyle=light?'#7241b3':'#dfc6ff';
  for (const [x,y,r] of [[.025,.41,1],[.979,.68,1.18],[.37,.054,.8],[.72,.966,.83],[.925,.962,.5]]) {
    ctx.save();
    ctx.translate(w*x,h*y);
    ctx.scale(r,r);
    ctx.globalAlpha=light ? .43 : .56;
    ctx.fill(star);
    ctx.restore();
  }
  for(let i=0;i<92;i++){
    const offset=10+(i*73%34);
    const along=(i*.61803398875)%1;
    const x=i%2?w*along:i%4?offset:w-offset;
    const y=i%2?i%4===1?offset:h-offset:h*along;
    ctx.globalAlpha=.12+(i*37%19)*.015;
    ctx.beginPath();
    ctx.arc(x,y,.7+i*13%9/8,0,2*Math.PI);
    ctx.fill();
  }
  ctx.restore();
}

function paintPattern(ctx, palette, id, light, width, height) {
  const accent = palette.levels[3];
  // Keep the strongest part of each bloom outside the text and grid.
  function bloom(x,y,rx,ry,color,strength) {
    ctx.save();
    ctx.translate(width*x,height*y);
    ctx.scale(width*rx,height*ry);
    const wash = ctx.createRadialGradient(0,0,0,0,0,1);
    wash.addColorStop(0,color);
    wash.addColorStop(.55,color+'65');
    wash.addColorStop(1,color+'00');
    ctx.globalAlpha = strength * (light ? .76 : 1);
    ctx.fillStyle = wash;
    ctx.fillRect(-1,-1,2,2);
    ctx.restore();
  }
  if (id === 'celadon' || id === 'amber') {
    if (light) {
      bloom(.12,-.12,.69,.75,'#8fb9c8',.72);
      bloom(.96,1.08,.54,.70,'#93bcc4',.62);
    } else {
      bloom(.14,-.15,.60,.53,'#7cc3cb',.16);
      bloom(.95,1.14,.46,.50,'#72b39c',.12);
    }
  } else if (id === 'glacier' || id === 'glow') {
    bloom(.19,-.08,.56,.54,accent,.20);
    if(id==='glacier')bloom(.015,-.12,.38,.46,'#95eeff',.16);
    bloom(.84,1.09,.47,.61,id==='glacier'?'#36deda':palette.levels[4],.14);
  } else if (id === 'moss' || id === 'github') {
    bloom(.06,-.08,.52,.55,'#24b5a2',.14);
    bloom(.98,1.14,.5,.52,'#9dc94c',.11);
  } else if (id === 'violet') {
    paintStars(ctx,light,width,height);
    bloom(.76,-.02,.38,.51,'#a264ff',.19);
    bloom(.24,1.1,.47,.56,'#586dff',.15);
  } else if (id === 'sakura') {
    bloom(.90,1.05,.48,.58,'#ff629d',.13);
    bloom(.12,-.08,.45,.54,'#9171fe',.12);
    paintPetals(ctx,light,width,height);
  }
}

export const SHARE_FIELDS = {
  total:'Total tokens', active:'Active days', rhythm:'Weekday + hour', weekday:'Peak weekday', hour:'Peak hour', longest:'Longest streak',
  current:'Current streak', average:'Daily average', peak:'Peak day', sessions:'Sessions',
};
export const DEFAULT_FIELDS = ['total','active','rhythm','longest'];

const SCALE = 2;
function smoothContext(canvas) {
  const ctx=canvas.getContext('2d');
  ctx.imageSmoothingEnabled=true;
  ctx.imageSmoothingQuality='high';
  return ctx;
}

// Reduce small contour ripples on scanned signatures at source resolution.
// Recover edge contrast after filtering. Preserve coverage at narrow tips
// where the two sides of a stroke are closer than the filter radius.
function refineInk(mark) {
  const w=mark.naturalWidth || mark.width, h=mark.naturalHeight || mark.height;
  if(h<320 || w*h>6000000) return mark;
  const layer=document.createElement('canvas');
  layer.width=w;
  layer.height=h;
  const ctx=layer.getContext('2d',{willReadFrequently:true});
  if(!('filter' in ctx)) return mark;
  ctx.drawImage(mark,0,0);
  const source=ctx.getImageData(0,0,w,h);
  ctx.clearRect(0,0,w,h);
  ctx.filter='blur('+Math.min(3,h/240)+'px)';
  ctx.drawImage(mark,0,0);
  const soft=ctx.getImageData(0,0,w,h).data;
  const pixels=source.data;
  for(let i=3;i<pixels.length;i+=4) {
    if(!soft[i] && !pixels[i]) continue;
    let alpha=soft[i];
    // Smooth along the local tangent on straight edges. Stop at bends or
    // gaps so neighbouring strokes don't merge and corners stay distinct.
    const dx=soft[i+8]-soft[i-8], dy=soft[i+8*w]-soft[i-8*w];
    const normal=Math.hypot(dx,dy);
    const radius=Math.min(13,Math.round(h/50));
    const x=(i>>2)%w, y=Math.floor((i>>2)/w);
    if(normal>38 && x>radius && x<w-radius-1 && y>radius && y<h-radius-1) {
      let sum=alpha, mass=1;
      for(let d=2;d<=radius;d+=2) {
        const tx=d*dy/normal, ty=-d*dx/normal;
        const ix=Math.floor(tx), iy=Math.floor(ty), fx=tx-ix, fy=ty-iy;
        const offset=4*(iy*w+ix);
        const sample=sign=>{
          const j=i+sign*offset, k=j+sign*4*w;
          return (1-fy)*((1-fx)*soft[j]+fx*soft[j+4*sign]) +
            fy*((1-fx)*soft[k]+fx*soft[k+4*sign]);
        };
        const a=sample(1), b=sample(-1);
        if(Math.max(Math.abs(a-alpha),Math.abs(b-alpha))>62) break;
        const weight=1-d/(radius+2);
        sum+=weight*(a+b);
        mass+=2*weight;
      }
      alpha=sum/mass;
    }
    const edge=Math.max(0,Math.min(255,(alpha-127.5)*3.3+127.5));
    const weight=Math.min(1,soft[i]/105);
    pixels[i]=edge*weight+pixels[i]*(1-weight);
  }
  ctx.putImageData(source,0,0);
  return layer;
}
const signatures=new Map();
export function clearSignatureCache() { signatures.clear(); }
async function signatureMask(scheme,h,image) {
  const key=scheme+h;
  if(!signatures.has(key)) {
    const mark=new Image();
    const vector=image ? image.startsWith('data:image/svg+xml;') : document.documentElement.dataset.signature==='vector';
    mark.src=image || (vector ? '/api/signature.svg' : '/api/signature-'+scheme+'.png');
    const pending=mark.decode().then(()=>{
      const aspect=mark.naturalWidth/mark.naturalHeight;
      const target=Math.max(1,Math.floor(Math.min(h,(h===62?190:450)/aspect)*SCALE));
      let src;
      if(vector) {
        // Rasterize the original paths at four samples per output axis.
        src=document.createElement('canvas');
        src.height=target*4;
        src.width=Math.max(1,Math.round(src.height*aspect));
        smoothContext(src).drawImage(mark,0,0,src.width,src.height);
        // Keep the supplied curves intact. Only raster inputs need contour cleanup.
      } else src=refineInk(mark);
      while(src.height>target) {
        const layer=document.createElement('canvas');
        layer.height=Math.max(target,Math.ceil(src.height/2));
        layer.width=Math.max(1,Math.round(layer.height*aspect));
        smoothContext(layer).drawImage(src,0,0,layer.width,layer.height);
        src=layer;
      }
      return src;
    });
    signatures.set(key,pending);
    pending.catch(()=>signatures.delete(key));
  }
  return signatures.get(key);
}

export async function renderShareCard({ ink, layout='classic', personal=false, signatureImage=null, signature='', handwritten=false, percentages=false, fields = DEFAULT_FIELDS, pattern = 'auto', data, prefs, colorScheme, activePool, activeSource, msg, title, showStats = true, showVendors = true }) {
  const palette = resolveSharePalette(prefs || {}, colorScheme);

  const effect = pattern === 'auto' ? document.documentElement.dataset.palette : pattern;
  const selected = [...new Set(fields.filter(key=>Object.hasOwn(SHARE_FIELDS,key)))].slice(0,4);
  showStats = showStats && selected.length > 0;
  const orbit = layout === 'orbit';
  const calendar = layout === 'square';
  const square = calendar || orbit;
  const annual = square || layout === 'year';
  const width = 1600;
  const vendors = activePool ? [] : shareVendors(data.stats.pools);
  const legend = showVendors && vendors.length > 0;
  const height = square ? width : 484 + (annual ? 136 : 0) + (showStats ? 110 : 0) + (legend ? 94 : 0);
  const canvas = document.createElement('canvas');
  canvas.width = width*SCALE;
  canvas.height = height*SCALE;
  const ctx = smoothContext(canvas);
  ctx.scale(SCALE,SCALE);

  const backdrop = ctx.createLinearGradient(0, 0, width, height);
  backdrop.addColorStop(0, palette.sky);
  backdrop.addColorStop(.55, palette.bg);
  backdrop.addColorStop(1, palette.horizon);
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, width, height);

  // One continuous surface keeps the heatmap legible at thumbnail size.
  ctx.fillStyle = effect === 'plain' ? palette.card : palette.card + 'ba';
  ctx.fillRect(0, 0, width, height);
  paintPattern(ctx, palette, effect, colorScheme === 'light',width,height);

  const innerX = 66;
  const innerRight = width - innerX;
  const gridW = innerRight - innerX;
  const font = '"Segoe UI", system-ui, sans-serif';
  const text = (value, x, y, size, weight, color, maxWidth = gridW) => {
    ctx.font = weight + ' ' + size + 'px ' + font;
    ctx.fillStyle = color;
    if (ctx.measureText(value).width > maxWidth) {
      const chars = Array.from(value);
      while (chars.length && ctx.measureText(chars.join('') + '…').width > maxWidth) chars.pop();
      value = chars.join('') + '…';
    }
    ctx.fillText(value, x, y);
    return ctx.measureText(value).width;
  };
  const date = day => formatShortDate(day,msg) + ', ' + day.slice(0,4);
  const isFullYearRange = annual && /^\d{4}$/.test(data.range || '');
  const rangeLabelText = isFullYearRange
    ? [
        date(data.range + '-01-01') + '  –  ' + date(data.range + '-12-31'),
        data.rangeEnd < data.range + '-12-31' && ('Through ' + formatShortDate(data.rangeEnd, msg)),
      ].filter(Boolean).join('   ·   ')
    : date(data.rangeStart) + '  –  ' + date(data.rangeEnd);
  const scope = [
    rangeLabelText,
    data.recordedOnly && 'Recorded days only',
    activeSource && activeSource !== 'all' && (msg.sources[activeSource] || activeSource),
    activePool && vendorLabel(activePool),
  ].filter(Boolean).join('   ·   ');
  ctx.textAlign = 'right';
  text(scope, innerRight, 83, 25, 500, palette.muted, 1000);
  const limit = gridW - Math.min(1000, ctx.measureText(scope).width) - 100;
  ctx.textAlign = 'left';
  drawBrandMark(ctx, innerX, 49, 38, palette, colorScheme === 'light');
  const titleLimit = limit;
  const heading = title || 'toki-tiles';
  let size = square ? 36 : 38;
  while (size > 26) {
    ctx.font = '600 ' + size + 'px ' + font;
    if (ctx.measureText(heading).width <= titleLimit) break;
    size--;
  }
  text(heading, innerX + 56, square ? 81 : 83, size, 600, palette.fg, titleLimit);
  if (layout === 'year') {
    text(data.rangeStart.slice(0, 4), innerX - 4, 211, 124, 700, palette.fg);
  }
  let classicSigWidth = 0;
  const drawSignature = async () => {
    if (personal) {
      const h = orbit ? 68 : calendar ? 112 : annual ? 108 : legend ? 46 : 48;
      const mask=await signatureMask(colorScheme,h,signatureImage);
      const layer=document.createElement('canvas');
      layer.width=mask.width;
      layer.height=mask.height;
      const pen=smoothContext(layer);
      pen.drawImage(mask,0,0);
      pen.globalCompositeOperation='source-in';
      let {mode,start,end}=normalizeInk(ink);
      if (mode === 'solid') {
        if (colorScheme === 'light' && start === '#ffffff') start = palette.fg;
        if (colorScheme === 'dark' && start === '#000000') start = palette.fg;
      } else if (mode === 'fade' && colorScheme === 'dark' && start === '#000000' && end === '#ed287f') {
        start = palette.fg;
        end = palette.levels[3];
      }
      if(mode==='solid') pen.fillStyle=start;
      else {
        const wash=pen.createLinearGradient(0,0,layer.width,layer.height*.45);
        wash.addColorStop(0,start);
        wash.addColorStop(1,end+(mode==='fade'?'d9':''));
        pen.fillStyle=wash;
      }
      pen.fillRect(0,0,layer.width,layer.height);
      const maxW = orbit ? 280 : calendar ? 400 : annual ? 450 : legend ? 200 : 210;
      const ratio=Math.min(h/layer.height,maxW/layer.width);
      const w=layer.width*ratio, drawnHeight=layer.height*ratio;
      if (orbit) {
        const x = innerRight - w;
        ctx.drawImage(layer, Math.round(x * SCALE) / SCALE, 108 + (h - drawnHeight) / 2, w, drawnHeight);
      } else if (annual) {
        const x = innerRight - w;
        ctx.drawImage(layer,Math.round(x*SCALE)/SCALE,(calendar?164:119)+(h-drawnHeight)/2,w,drawnHeight);
      } else if (legend) {
        const x = innerX;
        const y = (height - 108) - 34 + (h - drawnHeight) / 2;
        ctx.drawImage(layer,Math.round(x*SCALE)/SCALE,y,w,drawnHeight);
        classicSigWidth = w;
      } else {
        const x = innerRight - w;
        const y = height - 76 + (h - drawnHeight) / 2;
        ctx.drawImage(layer,Math.round(x*SCALE)/SCALE,y,w,drawnHeight);
      }
    } else if (signature) {
      const face = handwritten ? '"Segoe Script","KaiTi","Bradley Hand",cursive' : font;
      let px = (orbit ? 34 : calendar ? 44 : annual ? 38 : legend ? 26 : 27) + (handwritten ? (square ? 6 : 5) : 0);
      const max = orbit ? 340 : calendar ? 460 : annual ? 980 : legend ? 340 : 420;
      ctx.fillStyle = palette.fg;
      ctx.globalAlpha = .82;
      do { ctx.font = '500 '+px+'px '+face; } while(ctx.measureText(signature).width>max && --px>=22);
      const letters=Array.from(signature);
      const count=letters.length;
      while (letters.length && ctx.measureText(letters.join('')+'…').width>max && ctx.measureText(signature).width>max) letters.pop();
      const label = letters.join('')+(letters.length<count?'…':'');
      if (orbit) {
        ctx.textAlign = 'right';
        ctx.fillText(label, innerRight, 146);
      } else if (annual) {
        ctx.textAlign = 'right';
        ctx.fillText(label, innerRight, calendar ? 270 : 206);
      } else if (legend) {
        ctx.textAlign = 'left';
        ctx.fillText(label, innerX, height - 108);
        classicSigWidth = ctx.measureText(label).width;
      } else {
        ctx.textAlign = 'right';
        ctx.fillText(label, innerRight, height - 42);
      }
      ctx.globalAlpha=1;
      ctx.textAlign='left';
    }
  };
  await drawSignature();

  const stats = data.poolStats?.[activePool] || data.stats;
  const yearLabel = data.rangeStart.slice(0, 4);
  let heroMetric = null;
  let secondaryMetrics = [];
  if (showStats) {
    const weekday = stats.peakWeekday && msg.insights.weekdaysShort[stats.peakWeekday.dow];
    const hour = stats.codingRhythm?.peakHour;
    const day = stats.peakDay;
    const values = {
      total: [msg.share.totalTokens, formatCompactTokens(stats.totalTokens)],
      active: [msg.share.activeDays, stats.activeDays + msg.units.days],
      weekday: ['Peak Weekday',weekday || '–'],
      hour: ['Peak Hour',hour == null ? '–' : String(hour).padStart(2,'0') + ':00'],
      rhythm: [hour == null ? 'Peak Weekday' : 'Peak Weekday · Peak Hour',
        hour == null ? weekday || '–' : (weekday || '–') + ' · ' + String(hour).padStart(2,'0') + ':00'],
      longest: [msg.share.longestStreak, stats.longestStreak + msg.units.days],
      current: ['Current Streak', stats.currentStreak + msg.units.days],
      average: ['Daily Average', formatCompactTokens(stats.dailyAvg || 0)],
      peak: [day ? 'Peak Day · ' + formatShortDate(day.date,msg) : 'Peak Day', day ? formatCompactTokens(day.tokens) : '–'],
      sessions: ['Sessions', stats.totalSessions ? stats.totalSessions.toLocaleString('en-US') : '–'],
    };
    const metrics = selected.map(key=>values[key]);
    if (calendar) {
      heroMetric = metrics.shift();
      secondaryMetrics = metrics;
      text(yearLabel + '   ·   ' + heroMetric[0], innerX + 2, 162, 26, 500, palette.muted, 900);
      ctx.font = '700 132px ' + font;
      const heroSize = Math.min(132, Math.floor(132 * 900 / Math.max(1, ctx.measureText(heroMetric[1]).width)));
      text(heroMetric[1], innerX - 4, 282, heroSize, 700, palette.fg, 900);
      if (secondaryMetrics.length > 0) {
        ctx.fillStyle = palette.border;
        ctx.fillRect(innerX, 312, gridW, 1.5);
        ctx.fillRect(innerX, 414, gridW, 1.5);
        const colW = gridW / secondaryMetrics.length;
        ctx.textAlign = 'center';
        secondaryMetrics.forEach(([label, value], i) => {
          if (i > 0) {
            ctx.fillStyle = palette.border;
            ctx.fillRect(innerX + i * colW, 328, 1, 70);
          }
          const cx = innerX + (i + 0.5) * colW;
          text(value, cx, 364, 46, 650, palette.fg, colW - 28);
          text(label, cx, 396, 23, 500, palette.muted, colW - 28);
        });
        ctx.textAlign = 'left';
      }
    } else if (orbit) {
      heroMetric = metrics.shift();
      secondaryMetrics = metrics;
      if (secondaryMetrics.length > 0) {
        const colW = gridW / secondaryMetrics.length;
        const baseY = legend ? 1336 : 1428;
        ctx.textAlign = 'center';
        secondaryMetrics.forEach(([label, value], i) => {
          if (i > 0) {
            ctx.fillStyle = palette.border;
            ctx.fillRect(innerX + i * colW, baseY - 40, 1, 78);
          }
          const cx = innerX + (i + 0.5) * colW;
          text(value, cx, baseY, 52, 650, palette.fg, colW - 30);
          text(label, cx, baseY + 34, 23, 500, palette.muted, colW - 30);
        });
        ctx.textAlign = 'left';
      }
    } else {
      ctx.textAlign = 'center';
      metrics.forEach(([label, value], i) => {
        const x = innerX + (i+.5) * gridW / metrics.length;
        const base = annual ? 302 : 166;
        text(value, x, base, 44, 650, palette.fg);
        text(label, x, base+39, 24, 500, palette.muted);
      });
      ctx.textAlign = 'left';
    }
  } else if (calendar) {
    text(yearLabel, innerX - 4, 282, 148, 700, palette.fg, 900);
  }

  const empty = colorScheme === 'dark'
    ? mixHex(palette.levels[0], '#ffffff', .96)
    : palette.levels[0];
  const weekCount = data.weekCount || 52;

  if (calendar) {
    // 十二月令: complete 12-month (Jan–Dec) 4×3 porcelain calendar almanac.
    const yearNum = Number(yearLabel);
    const dayByKey = new Map();
    for (const d of data.days) {
      if (!d.inactive && d.d) dayByKey.set(d.d, d);
    }
    const availTop = showStats ? (secondaryMetrics.length > 0 ? 444 : 330) : 330;
    const availBottom = legend ? height - 148 : height - 64;
    const colGap = 44;
    const boxW = (gridW - colGap * 3) / 4;
    const gap = 6;
    let cell = Math.floor((boxW - gap * 6) / 7);
    const labelBand = 38;
    const rowGap = 26;
    const maxCellByH = Math.floor(((availBottom - availTop - rowGap * 2 - labelBand * 3) / 6) - gap);
    cell = Math.max(20, Math.min(cell, maxCellByH));
    const step = cell + gap;
    const blockH = labelBand + 6 * step - gap;
    const totalH = blockH * 3 + rowGap * 2;
    const startY = availTop + Math.max(0, (availBottom - availTop - totalH) / 2);

    for (let m = 0; m < 12; m++) {
      const col = m % 4;
      const row = Math.floor(m / 4);
      const bx = innerX + col * (boxW + colGap) + Math.max(0, (boxW - (7 * step - gap)) / 2);
      const by = startY + row * (blockH + rowGap);
      text((msg.months[m] || '').toUpperCase(), bx, by + 20, 22, 600, palette.muted, boxW);
      const firstDow = (new Date(yearNum, m, 1).getDay() + 6) % 7;
      const daysInMonth = new Date(yearNum, m + 1, 0).getDate();
      for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
        const slot = firstDow + dayNum - 1;
        const dx = bx + (slot % 7) * step;
        const dy = by + labelBand + Math.floor(slot / 7) * step;
        const dk = `${yearNum}-${String(m + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
        const rec = dayByKey.get(dk);
        const isFuture = !rec || Boolean(rec.future);
        const lvl = !isFuture ? (activePool ? rec.pl?.[activePool] || 0 : rec.l || 0) : 0;
        ctx.save();
        if (isFuture) ctx.globalAlpha = 0.86;
        ctx.fillStyle = lvl ? palette.levels[lvl] : empty;
        roundRect(ctx, dx, dy, cell, cell, cell * 0.26);
        ctx.fill();
        ctx.restore();
      }
    }
  } else if (orbit) {
    // 岁时玉璧: complete 52/53-week concentric jade ring with center hero metric.
    const cx = width / 2;
    const cy = showStats && secondaryMetrics.length > 0 ? 696 : (legend ? 758 : 792);
    const rOuter = showStats && secondaryMetrics.length > 0 ? 462 : 504;
    const rInner = Math.round(rOuter * 0.54);
    const ringStep = (rOuter - rInner) / 7;
    const arcStep = (Math.PI * 2) / weekCount;
    const gapA = 0.014;
    const gapR = 4.5;

    for (let w = 0; w < weekCount; w++) {
      const a0 = -Math.PI / 2 + w * arcStep + gapA / 2;
      const a1 = a0 + arcStep - gapA;
      for (let r = 0; r < 7; r++) {
        const cell = data.days[w * 7 + r];
        if (!cell || cell.inactive) continue;
        const ri = rInner + r * ringStep + gapR / 2;
        const ro = rInner + (r + 1) * ringStep - gapR / 2;
        const displayLevel = !cell.future ? (activePool ? cell.pl?.[activePool] || 0 : cell.l || 0) : 0;
        ctx.save();
        if (cell.future) ctx.globalAlpha = 0.86;
        ctx.beginPath();
        ctx.arc(cx, cy, ro, a0, a1);
        ctx.arc(cx, cy, ri, a1, a0, true);
        ctx.closePath();
        ctx.fillStyle = displayLevel ? palette.levels[displayLevel] : empty;
        ctx.fill();
        ctx.restore();
      }
    }

    // 12 outer month dial labels around the jade ring.
    ctx.fillStyle = palette.muted;
    ctx.font = '500 24px ' + font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let m = 0; m < 12; m++) {
      const a = -Math.PI / 2 + ((m + 0.5) / 12) * Math.PI * 2;
      ctx.fillText(msg.months[m] || '', cx + Math.cos(a) * (rOuter + 40), cy + Math.sin(a) * (rOuter + 40));
    }

    // Center core monumental readout.
    ctx.textBaseline = 'alphabetic';
    const coreEyebrow = heroMetric ? `${yearLabel}  ·  ${heroMetric[0]}` : yearLabel;
    ctx.fillStyle = palette.muted;
    ctx.font = '600 24px ' + font;
    ctx.fillText(coreEyebrow, cx, cy - 72);
    const coreVal = heroMetric ? heroMetric[1] : yearLabel;
    ctx.font = '700 112px ' + font;
    const coreMaxW = rInner * 1.62;
    const coreSize = Math.min(112, Math.floor(112 * coreMaxW / Math.max(1, ctx.measureText(coreVal).width)));
    ctx.font = `700 ${coreSize}px ${font}`;
    ctx.fillStyle = palette.fg;
    ctx.fillText(coreVal, cx, cy + 28);
    ctx.fillStyle = palette.levels[3];
    ctx.font = '500 24px ' + font;
    ctx.fillText(`${stats.activeDays}${msg.units.days} active  ·  ${stats.longestStreak}${msg.units.days} streak`, cx, cy + 84);
    ctx.textAlign = 'left';
  } else {
    const step = (gridW + 6) / weekCount;
    const cellSize = Math.max(12, step - 6);
    const gridStartY = (annual ? 136 : 0) + (showStats ? 252 : 142);

    for (let idx = 0; idx < data.days.length; idx++) {
      const cell = data.days[idx];
      if (annual && cell.inactive) continue;
      const w = Math.floor(idx / 7);
      const r = idx % 7;
      const x = innerX + w * step;
      const y = gridStartY + r * step;
      const side = cellSize;

      const displayLevel = !cell.future && !cell.inactive ? (activePool ? cell.pl?.[activePool] || 0 : cell.l || 0) : 0;
      ctx.save();
      if (cell.inactive) ctx.globalAlpha = 0.18;
      else if (cell.future) ctx.globalAlpha = annual ? 0.88 : 0.78;
      ctx.fillStyle = displayLevel ? palette.levels[displayLevel] : empty;
      roundRect(ctx, x, y, side, side, side * 0.3);
      ctx.fill();
      ctx.restore();
    }

    const markers = getMonthMarkers(data.days, weekCount, msg.months);
    const monthY = gridStartY + 7 * step + 32;
    ctx.fillStyle = palette.muted;
    ctx.font = '500 22px "Segoe UI", system-ui, sans-serif';
    for (const mk of markers) {
      if (mk.alignEnd) {
        const w = ctx.measureText(mk.label).width;
        ctx.fillText(mk.label, innerRight - w, monthY);
      } else {
        ctx.fillText(mk.label, innerX + mk.weekIdx * step, monthY);
      }
    }
  }

  if (legend) {
    const css = getComputedStyle(document.documentElement);
    const y = height - 108;
    ctx.font = '500 24px ' + font;
    const items = vendors.map(({name,id,fraction})=>{
      const share = fraction < .001 ? '<0.1%' : (fraction * 100).toFixed(1) + '%';
      const label = name + (percentages && vendors.length > 1 ? '  ' + share : '');
      const color = css.getPropertyValue('--pool-' + id).trim() || palette.levels[3];
      return {label,color,fraction,width:ctx.measureText(label).width + 24};
    });
    const availableLegendWidth = !annual && classicSigWidth ? Math.max(360, gridW - classicSigWidth - 40) : gridW;
    const content = items.reduce((n,item)=>n+item.width,0);
    const gap = Math.min(48,Math.max(24,(availableLegendWidth-content)/Math.max(1,items.length-1)));
    const scale = Math.min(1,(availableLegendWidth-gap*(items.length-1))/content);
    let x = innerRight - content*scale - gap*(items.length-1);
    let cumulative = 0, start = innerX;
    items.forEach(({label,color,fraction,width},i)=>{
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x+6,y-8,6,0,Math.PI*2);
      ctx.fill();
      cumulative += fraction;
      const end = i === items.length-1 ? innerRight : innerX+Math.round(cumulative*gridW);
      ctx.fillRect(start, y+39, end-start, 6);
      start = end;
      text(label,x+23,y,24*scale,500,palette.fg);
      x += width*scale + gap;
    });
  }

  const preview=document.createElement('canvas');
  preview.width=width;
  preview.height=height;
  smoothContext(preview).drawImage(canvas,0,0,width,height);
  // Encode the full image only on Copy or Save, never on each keystroke.
  return { preview:preview.toDataURL('image/png'), canvas };
}
