// All motifs are drawn on the same 1200 × 640 artboard. Keep the grid and
// reading columns quiet even when a motif crosses the rim of the glass.
function wash(x, y, rx, ry, color, opacity, angle = 0) {
  return `<ellipse transform="translate(${x} ${y}) rotate(${angle})" rx="${rx}" ry="${ry}" fill="${color}" opacity="${opacity}" mask="url(#fade)"/>`;
}

function porcelain(light) {
  const main='M-3 131L39 118 67 70 142 49 177 -5 M39 118Q75 132 93 163L70 225 10 251 -3 239 M10 251L31 329 0 359M67 70L53 34 0 17M53 34L69 -5M142 49Q163 81 209 83L238 31 214 -6M238 31L327 12 343 -5M209 83L240 157 206 189 146 175 93 163M146 175L143 115 175 74M70 225L108 276 90 342 31 329M327 12L350 48 434 58 483 -7M350 48L317 95 267 88 238 31M434 58L442 103';
  const hair='M16 22L19 72 55 91M19 72L-4 90M39 118L13 161 21 199 70 225M21 199L-6 205M103 60L110 36 96 -6M110 36L152 36M93 163L81 117 105 94 143 115M105 94L103 60M189 80L190 23 166 10M190 23L225 11M262 26L283 60 340 62M283 60L267 88M390 53L409 10 369 -3M409 10L459 24M31 329L53 289 32 242M53 289L102 302M93 163L124 209 170 183M124 209L88 251';
  // The larger cracks keep the original line weight and soft glaze.
  const glaze = wash(84,0,805,526,'#69acb7',light ? .29 : .12,-13)
    + wash(1120,656,804,546,'#82bdb2',light ? .26 : .11,-17)
    + wash(358,-52,630,317,'#f9ffed',light ? .26 : .033,-12)
    + wash(1030,682,522,340,'#e4f6e1',light ? .22 : .029,-20);
  return [glaze,
    `<defs>
      <g id="fissures" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d="${main}" stroke-width="1.05"/>
        <path d="${hair}" stroke-width=".60" opacity=".88"/>
      </g>
      <g id="crackle">
        <use href="#fissures" transform="translate(-14 -4) scale(.80)"/>
        <use href="#fissures" transform="translate(1216 658) rotate(178) scale(.73)"/>
      </g>
    </defs>
    <g mask="url(#rim)">
      <use href="#crackle" transform="translate(.52 .75)" stroke="${light?'#fffbea':'#061620'}" opacity="${light?.87:.60}"/>
      <use href="#crackle" stroke="${light?'#2f6664':'#8ccac7'}" opacity="${light?.32:.25}"/>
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
  const flower = [1150, 578];
  const roseBase = light ? '#e5498a' : '#ff8ec0';
  const pinkMid = light ? '#ef82b5' : '#ffb5d8';
  const orchidTip = light ? '#c697f2' : '#dfc0ff';
  const backBase = light ? '#cf62a4' : '#f79fd0';
  const backTip = light ? '#b085ee' : '#c8a2ff';
  const veinCol = light ? '#be3472' : '#ff6eb0';
  const veilHi = light ? '#fff2f9' : '#fff0f7';
  const veilLow = light ? '#f7bad8' : '#f7c5e0';
  const creaseCol = light ? '#d27cb2' : '#e6a3cf';
  const rimHi = light ? '#fff7fc' : '#ffeef8';

  // The same fixed gestures read at different widths. Keep whole petals
  // away from the clip seams at x=600 and y=320.
  const petals = [
    // Upper arc: a broad face, two turns and a fading tail under the glass.
    ['s-turn', 234, 26, -65, .61, .94, .74, 'petalTurn'],
    ['s-open', 363, 43, 33, .84, 1, .86],
    ['s-boat', 438, 25, 128, .56, -1, .68, 'petalTurn'],
    ['s-curl', 513, 78, -104, .66, .92, .76],
    ['s-turn', 542, 149, -43, .71, -.93, .62, 'petalMist'],
    // One fold crosses the left edge. Smaller petals rotate back into the arc.
    ['s-curl', 43, 200, 116, 1.03, 1, .94],
    ['s-boat', 22, 249, -35, .58, .94, .69, 'petalTurn'],
    ['s-turn', 131, 167, 78, .51, -1, .56, 'petalTurn'],
    ['s-open', 243, 142, -35, .84, .98, .65],
    ['s-boat', 286, 125, 144, .51, -.95, .6, 'petalMist'],
    // The return path follows the flower. Let the middle stay open.
    ['s-boat', 789, 26, -26, .66, -1, .68, 'petalTurn'],
    ['s-open', 1177, 148, 55, .59, -.89, .8],
    ['s-turn', 1103, 196, -110, .56, .87, .51, 'petalMist'],
    ['s-curl', 1158, 389, -47, .92, -1, .91],
    ['s-boat', 1176, 443, 118, .57, -.96, .69, 'petalTurn'],
    ['s-open', 1043, 428, 39, .93, 1, .81],
    ['s-turn', 963, 407, -42, .65, .96, .53, 'petalMist', 'petalBokeh'],
    ['s-curl', 1016, 615, 69, .66, .94, .75, 'petalMist'],
    ['s-turn', 247, 620, -104, .61, .92, .74, 'petalTurn'],
    ['s-open', 136, 426, 106, .66, .92, .49, 'petalMist', 'petalBokeh'],
  ];

  return [wash(88,-45,620,450,'#ae8ace',light ? .22 : .16)
    + wash(1185,565,690,580,'#f378ad',light ? .34 : .21)
    + wash(866,5,590,145,'#ffb4ac',light ? .20 : .085,13),
    `<defs>
      <linearGradient id="petal" gradientUnits="userSpaceOnUse" x1="0" y1="14.8" x2="0" y2="-14.9">
        <stop stop-color="${roseBase}"/>
        <stop offset=".48" stop-color="${pinkMid}" stop-opacity=".94"/>
        <stop offset="1" stop-color="${orchidTip}" stop-opacity="${light ? '.82' : '.86'}"/>
      </linearGradient>
      <linearGradient id="petalTurn" gradientUnits="userSpaceOnUse" x1="-1" y1="14.5" x2="1" y2="-14.5">
        <stop stop-color="${backBase}" stop-opacity=".90"/>
        <stop offset=".55" stop-color="${pinkMid}" stop-opacity=".76"/>
        <stop offset="1" stop-color="${backTip}" stop-opacity="${light ? '.74' : '.76'}"/>
      </linearGradient>
      <linearGradient id="petalMist" gradientUnits="userSpaceOnUse" x1="0" y1="14.5" x2="0" y2="-14.5">
        <stop stop-color="${roseBase}" stop-opacity=".82"/>
        <stop offset=".54" stop-color="${pinkMid}" stop-opacity=".48"/>
        <stop offset="1" stop-color="${orchidTip}" stop-opacity=".14"/>
      </linearGradient>
      <linearGradient id="petalVeil" gradientUnits="userSpaceOnUse" x1="-7" y1="-13" x2="-2" y2="-4">
        <stop stop-color="${veilHi}" stop-opacity="${light ? '.62' : '.52'}"/>
        <stop offset="1" stop-color="${veilLow}" stop-opacity=".18"/>
      </linearGradient>
      <linearGradient id="petalRim" gradientUnits="userSpaceOnUse" x1="-3" y1="-12" x2="-3" y2="12">
        <stop stop-color="${rimHi}" stop-opacity=".54"/>
        <stop offset=".55" stop-color="${rimHi}" stop-opacity=".22"/>
        <stop offset="1" stop-color="${rimHi}" stop-opacity="0"/>
      </linearGradient>
      <g id="s-open">
        <path d="M-3 15C-2 9-12-1-7-11Q-5-14-2-15L.3-9.8Q2-13 5-14.4C11-9 10 0 4 6Q-1 11-3 15Z"/>
        <path d="M-1.8 12.6Q-.4 3.4 .2-5.6M-1.3 10.2Q-3.6 4.4-4.2-3.2M-.9 10.2Q2.4 4.2 3.6-3" fill="none" stroke="${veinCol}" stroke-width=".48" stroke-linecap="round" opacity=".18"/>
      </g>
      <g id="s-turn">
        <path d="M-3.4 14.5C-3.8 8.4-9.8-.4-6-10.4C-4.5-13.9-2.3-14.8-1-14.5L.4-10.4C1.6-13 3.1-13.9 4.5-13.4C7.9-10 7.4-1.2 2.6 6.4C-.4 11.1-2.2 13.1-3.4 14.5Z"/>
        <path d="M-2.5 11.9Q-2 3.2-.6-5.6" fill="none" stroke="${veinCol}" stroke-width=".46" stroke-linecap="round" opacity=".17"/>
      </g>
      <g id="s-curl">
        <path d="M-3 14.4C-6.2 7.8-10.2-1.2-6.2-10.4C-4.4-14.2-1.8-14.6-.5-11C1.4-13.6 3.6-14.2 5.4-12.6C9.4-7 7 3.4-3 14.4Z"/>
        <path d="M-7.9-2.2C-9.1-7.8-6.6-13-2.9-14.3L-.6-10.9C-3.3-8.4-5.7-5.5-7.9-2.2Z" fill="url(#petalVeil)"/>
        <path d="M-7.7-2.4C-5.5-5.6-3.2-8.4-.7-10.8" fill="none" stroke="${creaseCol}" stroke-width=".42" stroke-linecap="round" opacity=".32"/>
      </g>
      <g id="s-boat">
        <path d="M-3.4 14.2C-2.2 7.8-6.6-1.4-2.6-11.2C-1.1-14.4 1.1-14.8 2.4-12.6L1.4-9.6C2.8-11.4 4.1-11.5 4.6-9.6C5.6-3.4 2.8 5.6-3.4 14.2Z"/>
        <path d="M-2.1-11.2C-4.2-4.6-2.4 3.6-3 11.6" fill="none" stroke="url(#petalRim)" stroke-width=".58" stroke-linecap="round"/>
      </g>
    </defs>
    <g fill="url(#petal)" opacity="${light ? .44 : .48}">
      <g transform="translate(${flower.join(' ')}) rotate(16) scale(2.46)" opacity="${light ? .34 : .29}" filter="url(#soft)">
        ${[0,72,144,216,288].map(r=>`<use href="#s-open" transform="rotate(${r}) translate(3 -15)"/>`).join('')}
        <circle r="3.2" fill="#fff2f9" opacity=".42"/>
      </g>
      ${petals.map(([kind,x,y,r,s,face=1,op=1,fill='petal',blur=''])=>`<use href="#${kind}" fill="url(#${fill})"${blur ? ` filter="url(#${blur})"` : ''} opacity="${op}" transform="translate(${x} ${y}) rotate(${r}) scale(${(s*face).toFixed(3)} ${s})"/>`).join('')}
    </g>`];
}

function glacier(light) {
  const facets = Array.from({length:5}, (_,i)=>
    `<path d="M-12 ${168+i*13}Q18 ${48+i*9} ${72+i*11} ${28+i*6} T${337+i*9} -14Q${160+i*30} ${68-i*12} ${76+i*12} ${37+i*8} T-12 ${168+i*13}" fill="${i%2===0?'#bcf7ff':'#3b91c6'}" opacity="${(light ? .158 : .058)*(1-i*.11)}"/>`).join('');
  return [wash(95,12,755,465,light ? '#498dcd' : '#408dd5',light ? .29 : .22)
    + wash(1155,604,600,500,light ? '#53d0d5' : '#4bd8dd',light ? .23 : .14)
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
          <stop stop-color="white"/><stop offset=".16" stop-color="black"/>
          <stop offset=".84" stop-color="black"/><stop offset="1" stop-color="white"/>
        </linearGradient>
        <linearGradient id="ends" href="#sides" x2="0" y2="1"/>
        <mask id="rim">
          <rect width="1200" height="640" fill="url(#sides)"/>
          <rect width="1200" height="640" fill="url(#ends)" opacity=".65" style="mix-blend-mode:screen"/>
        </mask>
        <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.1"/></filter>
        <filter id="petalBokeh" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.55"/></filter>
      </defs>${anchoredScene(...layersForTheme, continuous)}</svg>`;
    layers.set(key, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
  }
  return layers.get(key);
}
