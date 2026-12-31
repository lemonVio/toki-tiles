// All motifs are drawn on the same 1200 × 640 artboard. Keep the grid and
// reading columns quiet; details live at the perimeter, not behind the data.
function wash(x, y, rx, ry, color, opacity, angle = 0) {
  return `<ellipse transform="translate(${x} ${y}) rotate(${angle})" rx="${rx}" ry="${ry}" fill="${color}" opacity="${opacity}" mask="url(#fade)"/>`;
}

function porcelain(light) {
  const main='M-3 131L39 118 67 70 142 49 177 -5 M39 118Q75 132 93 163L70 225 10 251 -3 239 M10 251L31 329 0 359M67 70L53 34 0 17M53 34L69 -5M142 49Q163 81 209 83L238 31 214 -6M238 31L327 12 343 -5M209 83L240 157 206 189 146 175 93 163M146 175L143 115 175 74M70 225L108 276 90 342 31 329M327 12L350 48 434 58 483 -7M350 48L317 95 267 88 238 31M434 58L442 103';
  const hair='M16 22L19 72 55 91M19 72L-4 90M39 118L13 161 21 199 70 225M21 199L-6 205M103 60L110 36 96 -6M110 36L152 36M93 163L81 117 105 94 143 115M105 94L103 60M189 80L190 23 166 10M190 23L225 11M262 26L283 60 340 62M283 60L267 88M390 53L409 10 369 -3M409 10L459 24M31 329L53 289 32 242M53 289L102 302M93 163L124 209 170 183M124 209L88 251';
  // A lighter lip beside each seam catches light through the glaze.
  const glaze = wash(95,26,640,402,'#62a9b6',light ? .41 : .17,-13)
    + wash(1100,656,690,480,'#78bbaf',light ? .4 : .16,-17)
    + wash(360,50,455,146,'#fbffed',light ? .54 : .058,-15)
    + wash(978,593,371,119,'#e1f6dc',light ? .51 : .046,-27);
  return [glaze,
    `<defs>
      <g id="fissures" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d="${main}" stroke-width="1.24"/>
        <path d="${hair}" stroke-width=".71" opacity=".9"/>
      </g>
      <g id="crackle">
        <use href="#fissures" transform="translate(-15 -4) scale(.66)"/>
        <use href="#fissures" transform="translate(1216 659) rotate(178) scale(.594)"/>
      </g>
    </defs>
    <g mask="url(#rim)">
      <use href="#crackle" transform="translate(.6 .88)" stroke="${light?'#fffbea':'#061620'}" opacity="${light?.87:.6}"/>
      <use href="#crackle" stroke="${light?'#2f6664':'#8ccac7'}" opacity="${light?.31:.24}"/>
    </g>
    ${wash(192,17,165,33,'#fffbe7',light ? .72 : .137,-14)}
    ${wash(208,15,81,8,'#fffff5',light ? .76 : .14,-14)}
    ${wash(1171,552,129,31,'#e5fff4',light ? .64 : .099,-47)}
    ${wash(1180,545,61,7,'#fffff4',light ? .59 : .077,-47)}`];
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
  // Offset the cleft toward the windward tip. Side views have one folded lip.
  const open = 'M-3 15C-2 9-12-1-7-11Q-5-14-2-15L.3-9.8Q2-13 5-14.4C11-9 10 0 4 6Q-1 11-3 15Z';
  const turned = 'M-6 14C-2 8-6 0-3-9Q-1-13 2-15L2.5-10.5 6-13C11-4 4 6-6 14Z';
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
    `<path d="M-12 ${168+i*13}Q18 ${48+i*9} ${72+i*11} ${28+i*6} T${337+i*9} -14Q${160+i*30} ${68-i*12} ${76+i*12} ${37+i*8} T-12 ${168+i*13}" fill="${i%2===0?'#f7ffff':(light?'#82b5dc':'#90d7ff')}" opacity="${(light ? .158 : .058)*(1-i*.11)}"/>`).join('');
  return [wash(95,12,745,470,'#679fd8',light ? .19 : .16)
    + wash(1155,604,600,500,'#72dfef',light ? .15 : .095)
    + wash(155,35,442,76,'#e9fbff',light ? .83 : .26,-17)
    + wash(1085,604,362,100,'#e9fbff',light ? .72 : .16,-22),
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
