// All motifs are drawn on the same 1200 × 640 artboard. Keep the grid and
// reading columns quiet; details live at the perimeter, not behind the data.
function wash(x, y, rx, ry, color, opacity, angle = 0) {
  return `<ellipse transform="translate(${x} ${y}) rotate(${angle})" rx="${rx}" ry="${ry}" fill="${color}" opacity="${opacity}" mask="url(#fade)"/>`;
}

function porcelain(light) {
  const ink = light ? '#427c89' : '#b9eced';
  return [wash(70,-100,735,414,'#82bbc8',light ? .38 : .145)
    + wash(1090,710,640,500,'#81bfae',light ? .32 : .105)
    + wash(510,-24,460,88,'#fffbed',light ? .67 : .038,-5)
    + wash(118,19,241,33,'#fafde9',light ? .36 : .056,-16)
    + wash(1080,602,216,61,'#beede1',light ? .27 : .061,-32),
    `<g fill="none" mask="url(#rim)">
      <g id="crackle" stroke-width=".94">
      <path d="M-6 162 58 127 92 64 157 41 179 -8M58 127 120 156 186 141 232 54 157 41M92 64 45 29 34 -5M45 29 -4 45M120 156 104 218 21 266 -9 254M21 266 36 320 4 391M186 141 251 181 316 148M232 54 318 7 356 13 382 -8M318 7 313 -7M36 320 90 341"/>
      <path d="M1204 235 1152 268 1138 327 1171 371 1204 366M1152 268 1092 231 1077 175M1138 327 1049 344M1171 371 1143 431 1160 497 1204 519M1143 431 1059 462 1032 523 1089 564 1160 497M1089 564 1100 612 1176 650M1100 612 1048 648M1032 523 968 527 923 604 942 650M923 604 854 581 807 649M1160 497 1184 574 1203 587"/>
      <path stroke-width=".65" opacity=".62" d="M58 127 46 84 5 77M46 84 45 29M21 266 5 209 58 127M1171 371 1190 337 1206 334M1100 612 1146 576 1184 574M923 604 1001 612 1032 523"/>
      </g>
      <use href="#crackle" transform="translate(.45 .85)" stroke="${light?'#fffef3':'#082129'}" opacity="${light?.52:.31}"/>
      <use href="#crackle" stroke="${ink}" opacity="${light?.21:.13}"/>
    </g>`];
}

function glaze(light) {
  const ink = light ? '#427c89' : '#b9eced';
  return [wash(100,-108,740,410,'#82bbc8',light ? .36 : .15)
    + wash(1050,710,665,495,'#81bfae',light ? .33 : .12)
    + wash(152,26,390,42,'#fffbed',light ? .63 : .06,-15)
    + wash(1090,606,420,54,'#ecfff8',light ? .54 : .05,-18),
    `<g fill="none" stroke="${ink}" opacity="${light ? .23 : .16}" mask="url(#rim)">
      <path d="M-40 298Q14 57 462 -17M776 666Q1130 602 1233 344"/>
      <path stroke-width="7" opacity=".32" d="M-42 276Q22 38 443 -19M806 669Q1136 609 1230 370"/>
      <path stroke-width="2" opacity=".45" d="M-38 329Q0 86 471 -12M697 664Q1104 594 1221 316"/>
    </g>`];
}

function ice(light) {
  const ink=light?'#fff':'#abedff';
  return [wash(95,12,755,465,'#388ddd',light ? .29 : .22)
    + wash(1155,604,600,500,'#43dfe5',light ? .23 : .14),
    `<defs>
      <linearGradient id="shelf" x2=".25" y2="1">
        <stop stop-color="${ink}" stop-opacity="0"/>
        <stop offset=".78" stop-color="${ink}" stop-opacity=".26"/>
        <stop offset="1" stop-color="${ink}"/>
      </linearGradient>
      <g id="ridge" fill="url(#shelf)">
        <path d="M-20 205 154 52 282 -8H-20Z"/>
        <path opacity=".55" d="M-20 205 154 52 86 172 -20 307Z"/>
        <path opacity=".8" d="M154 52 282 -8H472L86 172Z"/>
        <path opacity=".48" d="M86 172 472 -8 202 76Z"/>
        <path fill="none" stroke="${ink}" stroke-width="1.2" d="M-20 205 154 52 282 -8M86 172 326 60"/>
      </g>
    </defs>
    <g opacity="${light ? .78 : .32}" mask="url(#rim)">
      <use href="#ridge"/>
      <use href="#ridge" transform="translate(1200 640) rotate(180) scale(1.1 .9)"/>
    </g>`
    + wash(237,44,326,24,'#e2fbff',light ? .62 : .12,-24)];
}

function pixels(light) {
  const ink = light ? '#23764b' : '#4cc476';
  const blocks = rows => rows.map((row,y)=>[...row].map((c,x)=>c===' '?'':`
    <rect x="${x*24}" y="${y*24}" width="19" height="19" rx="3.3"
      fill="${c==='o'?'none':ink}" stroke="${ink}" opacity="${c==='o'?.21:Number(c)*.047}"/>`).join('')).join('');
  return [wash(56,14,630,416,'#249653',light ? .105 : .08),
    `<g opacity=".9">
      <g transform="translate(76 164) rotate(76)">${blocks([' 1o  2','132 3 12','o 12 1 2  1','22 3  1'])}</g>
      <g transform="translate(1120 442) rotate(-105)">${blocks(['1 2  1o1  1','4 3 12  1',' 22 3 2  1','3  2 1'])}</g>
    </g>`];
}

function night(light) {
  const ink = light ? '#6943ac' : '#efe2ff';
  const stars = [[18,156,6],[177,25,3],[395,67,5],[418,46,3],[626,86,6],[717,51,3],[822,29,4],[1177,163,7],
    [1188,223,3],[1181,481,6],[1024,631,3],[488,604,4],[727,575,4],[22,452,5],[115,631,4]];
  const dust = Array.from({length:58}, (_,i) => {
    const edge = i % 4, inset = 8 + i * 71 % (edge < 2 ? 62 : 23);
    const x = edge < 2 ? 132 + i * 139 % 885 : edge === 2 ? inset : 1200 - inset;
    const y = edge < 2 ? edge ? inset : 640 - inset : 64 + i * 79 % 540;
    return `<circle cx="${x}" cy="${y}" r="${.7 + (i % 4) * .2}" opacity=".44"/>`;
  }).join('');
  return [wash(980,-60,740,350,'#ad65fa',light ? .28 : .23,-21)
    + wash(244,594,740,205,'#728bff',light ? .27 : .18,-22)
    + wash(604,323,1000,125,'#dda1f9',light ? .14 : .055,-24),
    `<g fill="${ink}" opacity="${light ? .45 : .57}">${dust}
      ${stars.map(([x,y,r]) => `<path transform="translate(${x} ${y}) scale(${r})" d="M0 -1Q.1 -.1 1 0Q.1 .1 0 1Q-.1 .1-1 0Q-.1-.1 0-1"/>`).join('')}
    </g>`];
}

function blossom(light) {
  const flower = [1156,584];
  const petals = [[318,26,-52,.71],[372,49,49,.4],[557,75,68,.66],[856,26,25,.44],
    [1170,121,-40,.58],[22,269,62,.58],[1177,398,-42,.84],
    [38,619,36,.55],[467,616,64,.52],[936,618,-47,.4],[1113,612,50,.76]];
  // Petals inside the flower's halo or the peach wash recede into those layers.
  const recedes = (x,y) => Math.hypot(x-flower[0],y-flower[1]) < 235 ||
    Math.hypot((x-866)/460,(y-5)/164) < .94;
  const petal = 'M0 15 C-4 10 -15 -3 -5 -15 Q-2 -14 0 -10 Q3 -14 6 -14 C14 -2 7 11 0 15Z';
  return [wash(88,-45,620,450,'#ae8ace',light ? .24 : .17)
    + wash(1185,565,690,580,'#f378ad',light ? .34 : .2)
    + wash(866,5,590,145,'#ffb4ac',light ? .22 : .09,13),
    `<defs>
      <linearGradient id="petal" gradientUnits="userSpaceOnUse" x1="-7" y1="-12" x2="5" y2="15">
        <stop stop-color="${light ? '#e84e8d' : '#ff9fca'}"/>
        <stop offset="1" stop-color="${light ? '#a481ee' : '#bf9bff'}"/>
      </linearGradient>
      <linearGradient id="fadedPetal" href="#petal">
        <stop stop-color="${light ? '#e84e8d' : '#ff9fca'}"/>
        <stop offset=".46" stop-color="${light ? '#de70ae' : '#f6adde'}" stop-opacity=".86"/>
        <stop offset="1" stop-color="${light ? '#a481ee' : '#bf9bff'}" stop-opacity=".18"/>
      </linearGradient>
    </defs>
    <g fill="url(#petal)" opacity="${light ? .29 : .34}">
      <g transform="translate(${flower.join(' ')}) scale(2.45)" opacity=".32" filter="url(#soft)">
        ${[0,72,144,216,288].map(r=>`<path transform="rotate(${r}) translate(0 -15)" d="${petal}"/>`).join('')}
      </g>
      ${petals.map(([x,y,r,s])=>`<path fill="url(#${recedes(x,y)?'fadedPetal':'petal'})" transform="translate(${x} ${y}) rotate(${r}) scale(${s})" d="${petal}"/>`).join('')}
    </g>`];
}

function glacier(light) {
  const facets = Array.from({length:5}, (_,i)=>
    `<path d="M-12 ${168+i*13}Q18 ${48+i*9} ${72+i*11} ${28+i*6} T${337+i*9} -14Q${160+i*30} ${68-i*12} ${76+i*12} ${37+i*8} T-12 ${168+i*13}" fill="${i%2===0?'#bcf7ff':'#3b91c6'}" opacity="${(light ? .158 : .058)*(1-i*.11)}"/>`).join('');
  return [wash(95,12,755,465,'#388ddd',light ? .29 : .22)
    + wash(1155,604,600,500,'#43dfe5',light ? .23 : .14)
    + wash(195,25,364,31,'#e2fbff',light ? .58 : .09,-21),
    `<g>
      <g transform="translate(-22 -9) scale(1.25)">${facets}</g>
      <g transform="translate(1220 644) rotate(180) scale(1.25)" opacity=".94">${facets}</g>
    </g>`];
}

// Keep each corner anchored while the background wash follows the window.
function anchoredScene(washLayer,art,continuousSides) {
  // Split continuous lines only along the empty centre, never across a seam.
  const anchors = continuousSides ? ['xMinYMin','xMaxYMax'] : ['xMinYMin','xMaxYMin','xMinYMax','xMaxYMax'];
  const corners = anchors.map((align,i)=>
    `<svg viewBox="0 0 1200 640" preserveAspectRatio="${align} meet">
      <clipPath id="quarter${i}"><rect x="${i%2*600}" y="${i>1?320:0}" width="600" height="${continuousSides?640:320}"/></clipPath>
      <use href="#decoration" clip-path="url(#quarter${i})"/>
    </svg>`).join('');
  return `<svg viewBox="0 0 1200 640" preserveAspectRatio="none">${washLayer}</svg>
    <defs><g id="decoration">${art}</g></defs>${corners}`;
}

const patterns = { celadon:glaze, glacier:ice, moss:pixels, violet:night, sakura:blossom };
const layers = new Map();

export function surfaceLayer(id, light, {dashboard=false, width=1200, height=640}={}) {
  if (!Object.hasOwn(patterns, id)) return null;
  // Draw petals in the target viewport so square exports keep the same silhouette.
  const anchored = dashboard || id === 'sakura' || id === 'moss';
  const size = dashboard ? 'width="100%" height="100%"'
    : anchored ? `width="${width}" height="${height}"`
    : 'width="1200" height="640" viewBox="0 0 1200 640" preserveAspectRatio="none"';
  const key = id + light + size;
  if (!layers.has(key)) {
    const draw = dashboard && id==='celadon' ? porcelain : dashboard && id==='glacier' ? glacier : patterns[id];
    const layersForTheme = draw(light);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" ${size}>
      <defs>
        <radialGradient id="wash"><stop stop-color="white"/><stop offset="1" stop-color="black"/></radialGradient>
        <mask id="fade" maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill="url(#wash)"/></mask>
        <linearGradient id="sides">
          <stop stop-color="white"/><stop offset=".11" stop-color="black"/>
          <stop offset=".89" stop-color="black"/><stop offset="1" stop-color="white"/>
        </linearGradient>
        <linearGradient id="ends" href="#sides" x2="0" y2="1"/>
        <mask id="rim">
          <rect width="1200" height="640" fill="url(#sides)"/>
          <rect width="1200" height="640" fill="url(#ends)" opacity=".65" style="mix-blend-mode:screen"/>
        </mask>
        <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.1"/></filter>
      </defs>${anchored ? anchoredScene(...layersForTheme, id==='celadon'||id==='glacier'||id==='moss') : layersForTheme.join('')}</svg>`;
    layers.set(key, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
  }
  return layers.get(key);
}
