// Desktop artwork is separate from the print layouts. Coordinates use the 1200 x 640 canvas.
function crackle(light) {
  const seams = 'M-10 105 81 76 133 88 217 40 242 -8M81 76 62 19 18 -4M62 19 101 -5M133 88 145 149 111 204 27 232 -8 210M145 149 258 121 296 70 217 40M258 121 293 170 360 185 399 157M296 70 384 50 436 -12M384 50 424 94 516 107 574 73 641 82 711 24 705 -6M516 107 493 161 444 181M574 73 566 10 521 -9M641 82 699 150 764 163 821 124M711 24 814 6 851 -6M27 232 38 321 -8 366M111 204 158 266 234 245 293 170';
  const branch = 'M0 153 45 138 81 76M38 321 136 297 158 266M424 94 399 157 444 181M493 161 533 211M764 163 793 220';
  return `<defs><g id="fissures" fill="none" stroke-linejoin="round">
    <path d="${seams}"/><path d="${branch}" opacity=".55" stroke-width=".8"/>
    <path d="${seams}" transform="translate(.4 1.1)" stroke="white" opacity="${light ? .9 : .18}"/>
    </g></defs>
    <g stroke="${light?'#427881':'#b2e6e7'}" opacity="${light ? .2 : .105}">
      <use href="#fissures"/><use href="#fissures" transform="translate(1200 640) rotate(180) scale(.88 1.04)"/>
    </g>`;
}

function ridges(light) {
  return `<defs>
    <linearGradient id="snow" x2="0" y2="1">
      <stop stop-color="${light?'#ffffff':'#a4e1ff'}" stop-opacity="${light ? .84 : .26}"/>
      <stop offset="1" stop-color="#d3f6ff" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="rock" x2="0" y2="1">
      <stop stop-color="${light?'#4287c4':'#418fcb'}" stop-opacity="${light ? .29 : .29}"/>
      <stop offset="1" stop-color="#5498cf" stop-opacity="0"/>
    </linearGradient>
    </defs>
    <g fill="url(#rock)">
      <path opacity=".53" d="M0 142 134 82 194 105 294 62 379 92 504 56 650 123 799 74 866 98 1020 64 1200 128V260H0Z"/>
      <path d="M0 175 105 116 230 154 356 100 398 104 474 61 512 74 582 32 622 68 648 75 695 112 754 83 828 123 893 100 1022 170 1135 109 1200 132V262H0Z"/>
    </g>
    <g fill="url(#snow)">
      <path d="M298 177 474 61 450 99 469 94 433 128 420 123ZM360 174 512 74 582 32 551 76 553 89 509 124 521 98 467 127 476 110Z"/>
      <path d="M582 32 622 68 648 75 695 112 650 94 635 97 601 63 606 86ZM582 32 575 86 550 107 569 99 511 168Z"/>
      <path d="M623 161 754 83 733 109 746 105 692 155ZM754 83 828 123 795 114 783 120ZM802 174 893 100 878 130 857 133Z"/>
      <path opacity=".6" d="M0 175 105 116 80 149 36 174 0 224ZM1022 170 1135 109 1112 142 1096 140 1038 189Z"/>
    </g>`;
}

function lattice(light) {
  const cells=[];
  for(let j=0;j<9;j++) for(let i=0;i<15;i++){
    const t=(i*13+j*17+i*j*7)%19;
    if(t>10) continue;
    cells.push(`<rect x="${i*38}" y="${j*38}" width="31" height="31" rx="5" fill-opacity="${t<5?.55:.04}" stroke-opacity=".6"/>`);
  }
  const ink=light?'#22824d':'#4fcb81';
  return `<defs><g id="squares" fill="${ink}" stroke="${ink}">${cells.join('')}</g></defs>
    <g opacity="${light ? .21 : .18}">
      <use href="#squares" transform="translate(-45 6) rotate(-26) skewX(12)"/>
      <use href="#squares" transform="translate(1270 532) rotate(154) skewX(12)"/>
    </g>`;
}

export function dashboardArt(id, light) {
  if(id==='celadon') return crackle(light);
  if(id==='glacier') return ridges(light);
  if(id==='moss') return lattice(light);
  if(id==='sakura') {
    const blooms=[[516,100,.85],[732,177,1.3],[277,205,.62],[570,518,.75],[874,464,.55]];
    return `<defs><g id="bloom"><circle r="1.8"/>${[0,72,144,216,288].map(r=>`<path transform="rotate(${r})" d="M0 -3C-10 -11 -14 -25 -4 -30L0 -25 4 -30C14 -25 10 -9 0 -3Z"/>`).join('')}</g></defs>
    <g fill="${light?'#d34683':'#ffadcf'}" opacity="${light ? .14 : .12}">${blooms.map(([x,y,s])=>`<use href="#bloom" transform="translate(${x} ${y}) rotate(${x}) scale(${s})"/>`).join('')}</g>`;
  }
  return `<g fill="${light?'#8159ce':'#e7d5ff'}" opacity=".36">${[[288,196],[347,172],[452,145],[554,120],[689,97],[775,76],[855,62],[436,546],[633,506],[816,468]].map(([x,y],i)=>`<path transform="translate(${x} ${y}) scale(${i%3? .52:1})" d="M0 -9Q1 -1 6 0Q1 1 0 9Q-1 1 -6 0Q-1 -1 0 -9"/>`).join('')}</g>`;
}
