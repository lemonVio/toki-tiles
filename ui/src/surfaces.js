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

function pixels(light) {
  const ink = light ? '#23764b' : '#4cc476';
  const blocks = rows => rows.map((row,y)=>[...row].map((c,x)=>c===' '?'':`
    <rect x="${x*24}" y="${y*24}" width="19" height="19" rx="3.3"
      fill="${c==='o'?'none':ink}" stroke="${ink}" opacity="${c==='o'?.21:Number(c)*.047}"/>`).join('')).join('');
  return [wash(56,14,630,416,'#249653',light ? .105 : .08),
    `<g opacity=".9">
      <g transform="translate(334 4) rotate(-12)">${blocks([' 1o  2','132 3 12','o 12 1 2  1','   3  1'])}</g>
      <g transform="translate(904 636) rotate(166)">${blocks(['1 2  1o1  1','4 3 12  1',' 22 3 2  1','3  2 1'])}</g>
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
  // Rounded shoulders and an off-centre notch stay visible at tile scale.
  const open = 'M.6 15C-1 12-11 5-10-5C-9.5-12-5-16-2-14Q-.6-13 .6-10.6Q3-15 5-14C11-12 12-4 9 2C7 7 2 11 .6 15Z';
  const turned = 'M-2 15C-2 10-9 3-8-6C-7-12-4-15-1-14L1-10.8Q4-15 6-13C13-7 8 5-2 15Z';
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
        ${[0,72,144,216,288].map(r=>`<path transform="rotate(${r}) translate(0 -15)" d="${open}"/>`).join('')}
      </g>
      ${petals.map(([x,y,r,s])=>`<path fill="url(#${recedes(x,y)?'fadedPetal':'petal'})" transform="translate(${x} ${y}) rotate(${r}) scale(${s})" d="${s < .6 ? turned : open}"/>`).join('')}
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

const patterns = { celadon:porcelain, glacier, moss:pixels, violet:night, sakura:blossom };
const layers = new Map();

export function surfaceLayer(id, light, {dashboard=false, width=1200, height=640}={}) {
  if (!Object.hasOwn(patterns, id)) return null;
  // Only the viewport changes between the dashboard and the export canvas.
  const size = dashboard ? 'width="100%" height="100%"' : `width="${width}" height="${height}"`;
  const key = id + light + size;
  if (!layers.has(key)) {
    const layersForTheme = patterns[id](light);
    const continuous = ['celadon', 'glacier', 'moss'].includes(id);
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
      </defs>${anchoredScene(...layersForTheme, continuous)}</svg>`;
    layers.set(key, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
  }
  return layers.get(key);
}
