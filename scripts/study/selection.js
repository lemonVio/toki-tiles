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
  diamond: 'M0-2.9 2.9 0 0 2.9-2.9 0Z',
  spark: 'M0-3.7Q.5-.5 3.7 0Q.5.5 0 3.7Q-.5.5-3.7 0Q-.5-.5 0-3.7Z',
  flag: 'M-2-2H2V3.5L0 2.15-2 3.5Z',
};
function previewCorner(container, tile) {
  const title = container.previousElementSibling;
  title.querySelector('svg')?.remove();
  container.querySelector('.sample')?.remove();
  if (!tile) return;
  const svg = tile.ownerSVGElement;
  const dot = svg.querySelector('rect.day-mark');
  if (container.className === 'corner' || container.className === 'ring') dot.setAttribute('rx', 2.4);
  const shape = shapes[container.className];
  let mark = dot;
  if (shape) {
    dot.style.display = 'none';
    mark = document.createElementNS(svg.namespaceURI, 'g');
    mark.setAttribute('class', 'sample');
    mark.setAttribute('pointer-events', 'none');
    const bounds = tile.getBBox();
    mark.setAttribute('transform', `translate(${bounds.x + bounds.width - .6} ${bounds.y + .6})`);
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
      dot.setAttribute('x', x + width / 2 - 2.4);
      dot.setAttribute('y', y + width / 2 - 2.4);
      dot.setAttribute('rx', 2.4);
      dot.style.fill = days.find(day => day.d === selected).l >= 3 ? 'var(--hm-0)' : 'var(--trace-fg)';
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
