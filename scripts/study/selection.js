import { renderChart } from '../../ui/src/heatmap.js';
import { getMessages } from '../../ui/src/i18n.js';
import { applyThemeTokens, THEME_PRESETS } from '../../ui/src/themes.js';

const corners = document.body.classList.contains('corners');
const days = Array.from({length: 7 * (corners ? 15 : 21)}, (_, i) => {
  const d = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
  const l = [0,0,0,1,1,2,2,3,3,4][Math.floor(Math.abs(Math.sin(i * 317.7) * 153.1) % 10)];
  return {d, l, t:l * 10000, estimated:true};
});
const active = days.filter(day => day.t);
const charts = [...document.querySelectorAll('article div')];
let selected = active.find(day => day.l === 4 && day.d > (corners ? '2026-02-15' : '2026-03-09')).d;
const palette = document.querySelector('#palette');
for (const preset of THEME_PRESETS) palette.add(new Option(preset.label, preset.id));
palette.value = 'celadon';
let scheme = 'dark';
function theme() { applyThemeTokens({themePreset:palette.value}, scheme); }
palette.onchange = theme;
document.querySelector('#mode').onclick = event => {
  scheme = scheme === 'dark' ? 'light' : 'dark';
  event.target.textContent = scheme === 'dark' ? '浅色模式' : '深色模式';
  theme();
};
function choose(date) {
  selected = date !== selected && active.some(day => day.d === date) ? date : null;
  paint();
}
const shapes = {
  square: 'M-1-1.8H1Q1.8-1.8 1.8-1V1Q1.8 1.8 1 1.8H-1Q-1.8 1.8-1.8 1V-1Q-1.8-1.8-1-1.8Z',
  spark: 'M0-2.8Q.55-.55 2.8 0Q.55.55 0 2.8Q-.55.55-2.8 0Q-.55-.55 0-2.8Z',
  petal: 'M-1-1.3C-1-3 1-3 1-1.3C2.7-1.8 3 .2 1.5 .5C2.4 2-.1 3 0 1.5C.1 3-2.4 2-1.5 .5C-3 .2-2.7-1.8-1-1.3Z',
};
function previewCorner(container, tile) {
  const title = container.previousElementSibling;
  title.querySelector('svg')?.remove();
  container.querySelector('.sample')?.remove();
  if (!tile) return;
  const svg = tile.ownerSVGElement;
  const dot = svg.querySelector('circle.day-mark');
  if (container.className !== 'edge') {
    const box = tile.getBBox();
    dot.setAttribute('cx', box.x + box.width - 3);
    dot.setAttribute('cy', box.y + 3);
    dot.setAttribute('r', 1.8);
    dot.style.setProperty('--mark-ink', 'var(--hm-ink-' + days.find(day => day.d === selected).l + ')');
  }
  const shape = shapes[container.className];
  let mark = dot;
  if (shape) {
    dot.style.display = 'none';
    mark = document.createElementNS(svg.namespaceURI, 'g');
    mark.setAttribute('class', 'sample');
    mark.setAttribute('pointer-events', 'none');
    mark.setAttribute('transform', `translate(${dot.cx.baseVal.value} ${dot.cy.baseVal.value})`);
    mark.style.setProperty('--mark-ink', dot.style.getPropertyValue('--mark-ink'));
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', shape);
    path.setAttribute('class', 'day-mark');
    mark.append(path);
    svg.append(mark);
    if (!matchMedia('(prefers-reduced-motion:reduce)').matches) {
      path.animate([{transform:'scale(.62)',opacity:.25},{transform:'scale(1)',opacity:1}],
        {duration:185,easing:'cubic-bezier(.2,.75,.25,1)'});
    }
  }
  const { x, y } = tile.getBBox();
  const zoom = document.createElementNS(svg.namespaceURI, 'svg');
  zoom.setAttribute('aria-hidden','true');
  zoom.setAttribute('viewBox', `${x - 1} ${y - 3.5} 16 16`);
  zoom.append(tile.cloneNode(), mark.cloneNode(true));
  title.append(zoom);
}
function paint() {
  for (const container of charts) {
    renderChart({
      container, data:{days}, compact:true, viewMode:'daily', selectedDate:selected,
      localeKey:'zh-CN', msg:getMessages('zh-CN'), onSelectDate:choose, onHover(){}, onLeave(){},
    });
    const tile = container.querySelector('.selected');
    if (corners) {
      previewCorner(container, tile);
      continue;
    }
    container.querySelector('.arrow')?.remove();
    if (!tile) continue;
    const { x, y, width } = tile.getBBox();
    if (container.className === 'center') {
      const dot = container.querySelector('.day-mark');
      dot.setAttribute('cx', x + width / 2);
      dot.setAttribute('cy', y + width / 2);
    }
    if (container.className === 'pointer') {
      const pointer = document.createElementNS(tile.namespaceURI, 'path');
      pointer.setAttribute('class','arrow');
      pointer.setAttribute('d', `M${x + width / 2 - 2.6} ${y - 3.1} h5.2 l-2.6 3 Z`);
      tile.ownerSVGElement.append(pointer);
      if (!matchMedia('(prefers-reduced-motion:reduce)').matches) {
        pointer.animate([{opacity:0,transform:'translateY(-1px)'},{opacity:1,transform:'none'}],{duration:170});
      }
    }
  }
  document.querySelector('output').textContent = '模拟数据　' + (selected || '未选中日期');
}
function step(direction) {
  const i = active.findIndex(day => day.d === selected);
  const next = i < 0 ? (direction > 0 ? 0 : active.length - 1) : (i + direction + active.length) % active.length;
  choose(active[next].d);
}
document.querySelector('#prev').onclick = () => step(-1);
document.querySelector('#next').onclick = () => step(1);
document.querySelector('#clear').onclick = () => choose(null);
document.addEventListener('keydown', event => {
  if (event.target === palette) return;
  if (event.key === 'ArrowRight') step(1);
  if (event.key === 'ArrowLeft') step(-1);
  if (event.key === 'Escape') choose(null);
});
theme();
paint();
