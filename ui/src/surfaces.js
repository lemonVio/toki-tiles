// All motifs are drawn on the same 1200 × 640 artboard. Keep the grid and
// reading columns quiet; details live at the perimeter, not behind the data.
function wash(x, y, rx, ry, color, opacity, angle = 0) {
  return `<ellipse transform="translate(${x} ${y}) rotate(${angle})" rx="${rx}" ry="${ry}" fill="${color}" opacity="${opacity}" mask="url(#fade)"/>`;
}

function glaze(light) {
  const ink = light ? '#427c89' : '#b9eced';
  return wash(70,-100,735,414,'#82bbc8',light ? .38 : .145)
    + wash(1090,710,640,500,'#81bfae',light ? .32 : .105)
    + wash(510,-24,460,88,'#fffbed',light ? .67 : .038,-5)
    + `<g stroke="${ink}" stroke-width=".95" fill="none" opacity="${light ? .17 : .11}" mask="url(#rim)">
      <path d="M-6 162 58 127 92 64 157 41 179 -8M58 127 120 156 186 141 232 54 157 41M92 64 45 29 34 -5M45 29 -4 45M120 156 104 218 21 266 -9 254M21 266 36 320 4 391M186 141 251 181 316 148M232 54 318 7 356 13 382 -8M318 7 313 -7M36 320 90 341"/>
      <path d="M1204 235 1152 268 1138 327 1171 371 1204 366M1152 268 1092 231 1077 175M1138 327 1049 344M1171 371 1143 431 1160 497 1204 519M1143 431 1059 462 1032 523 1089 564 1160 497M1089 564 1100 612 1176 650M1100 612 1048 648M1032 523 968 527 923 604 942 650M923 604 854 581 807 649M1160 497 1184 574 1203 587"/>
      <path opacity=".55" d="M58 127 46 84 5 77M46 84 45 29M21 266 5 209 58 127M1171 371 1190 337 1206 334M1100 612 1146 576 1184 574M923 604 1001 612 1032 523"/>
    </g>`;
}

function ice(light) {
  return wash(95,12,755,525,'#409fe7',light ? .28 : .25)
    + wash(1155,604,560,530,'#43dfe5',light ? .23 : .15)
    + `<g fill="${light ? '#fff' : '#9ce9ff'}" opacity="${light ? .60 : .19}" mask="url(#rim)">
      <path opacity=".65" d="M0 0H313L0 223Z"/>
      <path opacity=".38" d="M70 0H313L0 93Z"/>
      <path opacity=".36" d="M0 223 313 0 118 203Z"/>
      <path opacity=".35" d="M0 386 118 203 313 0 0 313Z"/>
      <path opacity=".33" d="M338 0H518L28 252Z"/>
      <path opacity=".75" d="M1200 284 1101 566 1200 486Z"/>
      <path opacity=".36" d="M896 640 1200 382 1101 566Z"/>
      <path opacity=".59" d="M843 640 1101 566 1049 640Z"/>
      <path opacity=".32" d="M1200 486V640H1049Z"/>
    </g>`
    + wash(258,62,409,30,'#e2fbff',light ? .44 : .08,-34);
}

function forest(light) {
  const leaves = [[-18,84,-21,1],[16,68,42,.84],[75,44,-9,.72],[100,34,54,.88],
    [142,21,13,.95],[201,-8,46,1.1],[-31,151,62,1.12],[-11,173,15,.7]];
  const branch = leaves.map(([x,y,r,s]) =>
    `<path transform="translate(${x} ${y}) rotate(${r}) scale(${s})" d="M0 0Q35 -37 92 -10Q62 15 30 10Z"/>`).join('');
  return wash(30,100,650,630,'#42ba8a',light ? .23 : .16)
    + wash(1090,690,600,510,'#accb58',light ? .25 : .15)
    + wash(354,-60,155,470,'#ffefac',light ? .39 : .09,38)
    + `<g fill="${light ? '#347458' : '#061910'}" filter="url(#soft)" opacity="${light ? .16 : .41}">
      <g transform="translate(-12 -20)">${branch}</g>
      <g transform="translate(1220 660) rotate(180) scale(.9)">${branch}</g>
    </g>`
    + wash(39,161,51,50,'#d0fbb1',.11) + wash(1130,588,83,68,'#ecffb6',.14);
}

function night(light) {
  const ink = light ? '#6943ac' : '#efe2ff';
  const stars = [[18,156,6],[177,25,3],[306,16,5],[822,29,4],[1177,163,7],
    [1188,223,3],[1181,481,6],[1024,631,3],[488,629,4],[22,452,5],[115,631,4]];
  const dust = Array.from({length:58}, (_,i) => {
    const edge = i % 4, inset = 4 + i * 71 % 23;
    const x = edge < 2 ? 132 + i * 139 % 885 : edge === 2 ? inset : 1200 - inset;
    const y = edge < 2 ? edge ? inset : 640 - inset : 64 + i * 79 % 540;
    return `<circle cx="${x}" cy="${y}" r="${.7 + (i % 4) * .2}" opacity=".44"/>`;
  }).join('');
  return wash(980,-60,740,350,'#ad65fa',light ? .28 : .23,-21)
    + wash(244,594,740,205,'#728bff',light ? .27 : .18,-22)
    + wash(604,323,1000,125,'#dda1f9',light ? .14 : .055,-24)
    + `<g fill="${ink}" opacity="${light ? .45 : .57}">${dust}
      ${stars.map(([x,y,r]) => `<path transform="translate(${x} ${y}) scale(${r})" d="M0 -1Q.1 -.1 1 0Q.1 .1 0 1Q-.1 .1-1 0Q-.1-.1 0-1"/>`).join('')}
    </g>`;
}

function blossom(light) {
  const petals = [[17,155,43,.68],[25,109,-27,.38],[161,31,62,.5],[259,13,12,.28],
    [794,23,52,.54],[1137,116,-24,.31],[1167,141,67,.6],[1183,187,31,.4],
    [1181,475,-43,.45],[1178,557,55,.53],[926,625,73,.61],[187,630,-52,.45],[20,480,48,.4]];
  const petal = 'M0 18C-3 9-18-4-6-18L0-12 5-18C19-6 4 12 0 18Z';
  return wash(88,-45,620,450,'#ae8ace',light ? .24 : .17)
    + wash(1185,565,690,580,'#f378ad',light ? .34 : .2)
    + wash(866,5,590,145,'#ffb4ac',light ? .22 : .09,13)
    + `<g fill="${light ? '#ce5488' : '#ffabc7'}" opacity="${light ? .32 : .38}">
      <g transform="translate(1193 580) scale(2.7)" opacity=".5" filter="url(#soft)">
        ${[0,72,144,216,288].map(r=>`<path transform="rotate(${r}) translate(0 -18)" d="${petal}"/>`).join('')}
      </g>
      ${petals.map(([x,y,r,s])=>`<path transform="translate(${x} ${y}) rotate(${r}) scale(${s})" d="${petal}"/>`).join('')}
    </g>`;
}

const patterns = { celadon:glaze, glacier:ice, moss:forest, violet:night, sakura:blossom };
const layers = new Map();

export function surfaceLayer(id, light) {
  if (!Object.hasOwn(patterns, id)) return null;
  const key = id + light;
  if (!layers.has(key)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="640" viewBox="0 0 1200 640" preserveAspectRatio="none">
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
        <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>
      </defs>${patterns[id](light)}</svg>`;
    layers.set(key, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
  }
  return layers.get(key);
}
