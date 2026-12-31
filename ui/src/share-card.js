import { surfaceLayer } from './surfaces.js';
import { shareYears, yearGrids } from '../../src/core/share-years.mjs';
import { resolveInk, inkStops } from '../../src/core/signature-ink.mjs';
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

async function paintPattern(ctx, palette, id, light, width, height) {
  if (id === 'glow') {
    const glow = ctx.createRadialGradient(0,0,0,0,0,width * .68);
    glow.addColorStop(0, palette.levels[3] + '38');
    glow.addColorStop(1, palette.levels[3] + '00');
    ctx.fillStyle = glow;
    ctx.fillRect(0,0,width,height);
    return;
  }
  const src = surfaceLayer(id, light, {width, height});
  if (!src) return;
  const image = new Image();
  image.src = src;
  await image.decode();
  ctx.drawImage(image, 0, 0, width, height);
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
  const cached = signatures.get(key);
  if(cached && cached.image === image) return cached.pending;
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
  signatures.set(key,{image,pending});
  pending.catch(()=>{if(signatures.get(key)?.pending===pending) signatures.delete(key);});
  return pending;
}

export async function renderShareCard({ ink, layout='classic', personal=false, signatureImage=null, signature='', handwritten=false, percentages=false, fields = DEFAULT_FIELDS, pattern = 'auto', data, prefs, colorScheme, activePool, activeSource, msg, title, showStats = true, showVendors = true }) {
  const palette = resolveSharePalette(prefs || {}, colorScheme);

  const effect = prefs?.customBg || prefs?.customAccent ? 'gradient'
    : pattern === 'auto' ? prefs?.themePreset || document.documentElement.dataset.palette : pattern;
  const selected = [...new Set(fields.filter(key=>Object.hasOwn(SHARE_FIELDS,key)))].slice(0,4);
  showStats = showStats && selected.length > 0;
  const orbit = layout === 'orbit';
  const calendar = layout === 'square';
  const square = calendar || orbit;
  const annual = square || layout === 'year';
  const grids = layout === 'year' ? yearGrids(data, activePool) : [];
  const extraRows = Math.max(0, Math.ceil(grids.length / 2) - 1);
  const width = 1600;
  const vendors = activePool ? [] : shareVendors(data.stats.pools);
  const legend = showVendors && vendors.length > 0;
  const height = square ? width : 484 + extraRows * 188 + (annual ? 112 : 0) + (showStats ? 110 : 0) + (legend ? 94 : 0);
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
  ctx.fillStyle = effect === 'plain' ? palette.card : palette.card + '91';
  ctx.fillRect(0, 0, width, height);
  await paintPattern(ctx, palette, effect, colorScheme === 'light',width,height);

  const innerX = 66;
  const innerRight = width - innerX;
  const gridW = innerRight - innerX;
  const font = '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif';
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
  const period = shareYears(data, activePool);
  const singleYear = period.length === 4;
  const firstYear = grids[0]?.year || data.range;
  const lastYear = grids.at(-1)?.year || data.range;
  const rangeLabelText = isFullYearRange || grids.length
    ? [
        date(firstYear + '-01-01') + '  –  ' + date(lastYear + '-12-31'),
        data.rangeEnd < lastYear + '-12-31' && ('Through ' + formatShortDate(data.rangeEnd, msg)),
      ].filter(Boolean).join('   ·   ')
    : date(data.rangeStart) + '  –  ' + date(data.rangeEnd);
  const scope = [
    rangeLabelText,
    data.recordedOnly && 'Recorded days only',
    activeSource && activeSource !== 'all' && (msg.sources[activeSource] || activeSource),
    activePool && vendorLabel(activePool),
  ].filter(Boolean).join('   ·   ');
  ctx.textAlign = 'right';
  text(scope, innerRight, 83, 25, 450, palette.muted, 1000);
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
    ctx.save();
    ctx.fillStyle = palette.fg;
    ctx.font = `400 ${singleYear ? 91 : 78}px Georgia, serif`;
    ctx.letterSpacing = '1px';
    ctx.fillText(period, innerX - 3, 181, 870);
    ctx.restore();
  }
  let classicSigWidth = 0;
  const paintInk = (context, x, width) => {
    const shown = resolveInk(ink, colorScheme, palette);
    if (shown.mode === 'solid') return shown.start;
    const wash = context.createLinearGradient(x,0,x+Math.max(1,width),0);
    for (const [offset,color] of inkStops(shown)) wash.addColorStop(offset,color);
    return wash;
  };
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
      pen.fillStyle = paintInk(pen, 0, layer.width);
      pen.fillRect(0,0,layer.width,layer.height);
      const maxW = orbit ? 280 : calendar ? 400 : annual ? 450 : legend ? 200 : 210;
      const ratio=Math.min(h/layer.height,maxW/layer.width);
      const w=layer.width*ratio, drawnHeight=layer.height*ratio;
      if (orbit) {
        const x = innerRight - w;
        ctx.drawImage(layer, Math.round(x * SCALE) / SCALE, 108 + (h - drawnHeight) / 2, w, drawnHeight);
      } else if (annual) {
        const x = innerRight - w;
        ctx.drawImage(layer,Math.round(x*SCALE)/SCALE,(calendar?164:99)+(h-drawnHeight)/2,w,drawnHeight);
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
      const max = orbit ? 340 : calendar ? 460 : annual ? (singleYear ? 980 : 680) : legend ? 340 : 420;
      ctx.globalAlpha = .94;
      do { ctx.font = '500 '+px+'px '+face; } while(ctx.measureText(signature).width>max && --px>=22);
      const letters=Array.from(signature);
      const count=letters.length;
      while (letters.length && ctx.measureText(letters.join('')+'…').width>max && ctx.measureText(signature).width>max) letters.pop();
      const label = letters.join('')+(letters.length<count?'…':'');
      const labelWidth = ctx.measureText(label).width;
      ctx.fillStyle = paintInk(ctx, !annual && legend ? innerX : innerRight - labelWidth, labelWidth);
      if (orbit) {
        ctx.textAlign = 'right';
        ctx.fillText(label, innerRight, 146);
      } else if (annual) {
        ctx.textAlign = 'right';
        ctx.fillText(label, innerRight, calendar ? 270 : 186);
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
      text(period + '   ·   ' + heroMetric[0], innerX + 2, 162, 26, 500, palette.muted, 900);
      ctx.font = '700 132px ' + font;
      const heroSize = Math.min(132, Math.floor(132 * 900 / Math.max(1, ctx.measureText(heroMetric[1]).width)));
      text(heroMetric[1], innerX - 4, 282, heroSize, 700, palette.fg, 900);
      if (secondaryMetrics.length > 0) {
        const colW = gridW / secondaryMetrics.length;
        ctx.textAlign = 'center';
        secondaryMetrics.forEach(([label, value], i) => {
          const cx = innerX + (i + 0.5) * colW;
          text(value, cx, 360, 46, 600, palette.fg, colW - 28);
          text(label, cx, 394, 23, 450, palette.muted, colW - 28);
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
          text(value, cx, baseY, 52, 600, palette.fg, colW - 30);
          text(label, cx, baseY + 34, 23, 450, palette.muted, colW - 30);
        });
        ctx.textAlign = 'left';
      }
    } else {
      ctx.textAlign = 'center';
      metrics.forEach(([label, value], i) => {
        const x = innerX + (i+.5) * gridW / metrics.length;
        const base = annual ? 278 : 166;
        text(value, x, base, 44, 600, palette.fg, gridW / metrics.length - 28);
        text(label, x, base+39, 24, 450, palette.muted, gridW / metrics.length - 28);
      });
      ctx.textAlign = 'left';
    }
  } else if (calendar) {
    text(period, innerX - 4, 282, singleYear ? 148 : 118, 700, palette.fg, 900);
  }

  const empty = colorScheme === 'dark'
    ? mixHex(palette.levels[0], '#ffffff', .96)
    : palette.levels[0];
  const weekCount = data.weekCount || 52;

  if (calendar) {
    // A rolling window can include two partial months with the same name.
    const byMonth = new Map();
    for (const day of data.days) {
      if (day.inactive || (!isFullYearRange && day.d > data.rangeEnd)) continue;
      const key = day.d.slice(0, 7);
      if (!byMonth.has(key)) byMonth.set(key, []);
      byMonth.get(key).push(day);
    }
    const count = Math.max(1, byMonth.size);
    const cols = Math.min(count, Math.ceil(Math.sqrt(count * 4 / 3)));
    const rows = Math.ceil(count / cols);
    const shortRow = Math.floor(count / rows);
    const longerRows = count % rows;
    const top = showStats && secondaryMetrics.length ? 438 : 330;
    const bottom = legend ? height - 148 : height - 64;
    const boxW = gridW / cols;
    const boxH = (bottom - top) / rows;
    const labelSize = Math.min(20, boxH * .086);
    const band = labelSize * 1.72;
    const step = Math.min(boxW / 8.4, (boxH - band) / 6.45);
    const cell = step * .84;
    let row = 0, col = 0;
    for (const [key, days] of byMonth) {
      const [year,month] = key.split('-').map(Number);
      const rowCount = shortRow + (row < longerRows ? 1 : 0);
      const bx = innerX + (col + (cols - rowCount + 1) / 2) * boxW - 3.42 * step;
      const by = top + (row + .5) * boxH - (band + step * 5.84) / 2;
      const label = msg.months[month-1].toUpperCase() + (isFullYearRange ? '' : ' ' + year);
      ctx.letterSpacing = '1.2px';
      text(label, bx, by + labelSize, labelSize, 600, palette.muted, boxW * .92);
      ctx.letterSpacing = '0px';
      const offset = (new Date(year, month-1, 1).getDay() + 6) % 7;
      for (const rec of days) {
        const slot = offset + Number(rec.d.slice(8)) - 1;
        const lvl = rec.future ? 0 : activePool ? rec.pl?.[activePool] || 0 : rec.l || 0;
        ctx.globalAlpha = rec.future ? .86 : 1;
        ctx.fillStyle = lvl ? palette.levels[lvl] : empty;
        roundRect(ctx, bx + slot % 7 * step, by + band + Math.floor(slot/7) * step, cell, cell, cell * .26);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (++col === rowCount) { col = 0; row++; }
    }
  } else if (orbit) {
    // Each week gets one angular slice of the selected period.
    const cx = width / 2;
    const cy = showStats && secondaryMetrics.length > 0 ? 696 : (legend ? 758 : 792);
    const rOuter = showStats && secondaryMetrics.length > 0 ? 462 : 504;
    const rInner = Math.round(rOuter * 0.54);
    const ringStep = (rOuter - rInner) / 7;
    const arcStep = (Math.PI * 2) / weekCount;
    const gapA = Math.min(.014, arcStep * .15);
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

    // Position labels at the midpoint of the weeks they describe.
    ctx.fillStyle = palette.muted;
    ctx.font = '500 24px ' + font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const spans = new Map();
    data.days.forEach((day, idx) => {
      if (day.inactive || (!isFullYearRange && day.future)) return;
      const key = day.d.slice(0, weekCount > 70 ? 4 : 7);
      if (!spans.has(key)) spans.set(key, {first:idx});
      spans.get(key).last = idx;
    });
    const occupied = [];
    for (const [key, {first,last}] of spans) {
      const pos = (first + last + 1) / (14 * weekCount);
      if (occupied.some(x => Math.min(Math.abs(pos-x),1-Math.abs(pos-x)) < .034)) continue;
      occupied.push(pos);
      const a = -Math.PI / 2 + pos * Math.PI * 2;
      const label = key.length === 4 ? key : msg.months[Number(key.slice(5))-1];
      ctx.fillText(label, cx + Math.cos(a) * (rOuter + 40), cy + Math.sin(a) * (rOuter + 40));
    }

    // Center core monumental readout.
    ctx.textBaseline = 'alphabetic';
    const coreEyebrow = heroMetric ? `${period}  ·  ${heroMetric[0]}` : period;
    ctx.fillStyle = palette.muted;
    ctx.font = '600 24px ' + font;
    if (heroMetric) ctx.fillText(coreEyebrow, cx, cy - 72, rInner * 1.75);
    const coreVal = heroMetric ? heroMetric[1] : period;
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
    const paired = grids.length > 1;
    const blockWidth = paired ? (gridW - 44) / 2 : gridW;
    const blocks = grids.length ? grids : [{days:data.days, weekCount}];
    blocks.forEach(({days, weekCount, year}, index) => {
      const left = innerX + (index % 2) * (blockWidth + 44);
      const row = Math.floor(index / 2);
      const gap = Math.min(6, blockWidth / weekCount * .22);
      const step = (blockWidth + gap) / Math.max(52, weekCount);
      const cellSize = step - gap;
      const gridLeft = left + (blockWidth - (weekCount - 1) * step - cellSize) / 2;
      const gridStartY = (annual ? 112 : 0) + (showStats ? 252 : 142) + Math.max(0, 28 - step) * 3 + row * 188;

      for (let idx = 0; idx < days.length; idx++) {
        const cell = days[idx];
        if (annual && cell.inactive) continue;
        const w = Math.floor(idx / 7);
        const r = idx % 7;
        const x = gridLeft + w * step;
        const y = gridStartY + r * step;
        const side = cellSize;

        const displayLevel = !cell.future && !cell.inactive ? (activePool ? cell.pl?.[activePool] || 0 : cell.l || 0) : 0;
        ctx.save();
        if (cell.inactive) ctx.globalAlpha = 0.18;
        else if (cell.future && !annual) ctx.globalAlpha = 0.78;
        ctx.fillStyle = displayLevel ? palette.levels[displayLevel] : empty;
        roundRect(ctx, x, y, side, side, side * 0.3);
        ctx.fill();
        ctx.restore();
      }

      const markers = getMonthMarkers(days, weekCount, msg.months);
      const monthY = gridStartY + 7 * step + 32;
      ctx.fillStyle = palette.muted;
      ctx.font = '500 22px ' + font;
      if (paired) {
        ctx.fillText(String(year), gridLeft, gridStartY - 13);
        ctx.font = '500 18px ' + font;
      }
      let right = -Infinity;
      for (const mk of markers) {
        const ref = days.slice(mk.weekIdx*7, mk.weekIdx*7+7).find(day=>!day.inactive);
        const label = weekCount > 70 ? ref.d.slice(0,4) : mk.label;
        if (weekCount > 70 && mk.weekIdx && ref.d.slice(5,7) !== '01') continue;
        const width = ctx.measureText(label).width;
        const x = Math.min(left + blockWidth - width, gridLeft + mk.weekIdx * step);
        if (x < right + 12) continue;
        ctx.fillText(label, x, monthY);
        right = x + width;
      }
    });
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
