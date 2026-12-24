/** The last page: the bay at night with everyone's lights, final worth, and how fortunes went. */
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { FLAGS, badgeEl, paintNight } from './art';
import { money, netWorth, type TycoonView } from './engine';

const DASH = ['', '7 4', '2 4', '10 3 2 3', '5 3', '12 4'];

function wealthChart(v: TycoonView): SVGSVGElement {
  const W = 300;
  const H = 110;
  const top = Math.max(...v.wealth.flat(), 1);
  const n = Math.max(1, v.wealth.length - 1);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'ty-chart');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'What everyone was worth after each round');
  svg.innerHTML = v.names
    .map((_, s) => {
      // A line stops where its player went under
      const end = v.out[s] ? v.wealth.findIndex((r) => r[s] === 0) : -1;
      const rows = end < 0 ? v.wealth : v.wealth.slice(0, end + 1);
      const d = rows.map((r, i) => `${i ? 'L' : 'M'}${(5 + (i / n) * (W - 10)).toFixed(1)} ${(5 + (1 - r[s]! / top) * (H - 10)).toFixed(1)}`).join('');
      return `<path d="${d}" fill="none" stroke="${FLAGS[s]!.color}" stroke-width="3" stroke-linejoin="round" stroke-dasharray="${DASH[s]}" vector-effect="non-scaling-stroke"/>`;
    })
    .join('');
  return svg;
}

export function renderResults(rc: ResultsCtx<TycoonView>): HTMLElement {
  const v = rc.view;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const night = h('canvas', { class: 'ty-night', attrs: { role: 'img', 'aria-label': 'The bay at night: every stop lit in its owner’s colour' } });
  night.width = 330 * dpr;
  night.height = 176 * dpr;
  const g = night.getContext('2d');
  if (g) {
    g.scale(dpr, dpr);
    paintNight(g, 330, 176, v);
  }
  const order = v.names.map((_, i) => i).sort((a, b) => Number(v.winners.includes(b)) - Number(v.winners.includes(a)) || netWorth(v, b) - netWorth(v, a));
  return h(
    'div',
    { class: 'ty-res' },
    h('div', {}, night, h('p', { class: 'ty-cap', text: 'Lights over the bay' })),
    h(
      'div',
      {},
      h(
        'table',
        { class: 'ty-table' },
        h('tr', {}, h('th', { text: 'Player' }), h('th', { text: 'Worth' }), h('th', { text: 'Rent taken' })),
        ...order.map((s) =>
          h('tr', { class: v.winners.includes(s) ? 'won' : '' }, h('td', {}, h('span', { class: 'ty-who' }, badgeEl(s, 9), h('span', { text: rc.players[s]?.name ?? v.names[s] ?? '?' }))), h('td', { text: v.out[s] ? 'out' : money(netWorth(v, s)) }), h('td', { text: money(v.rentIn[s]!) })),
        ),
      ),
      wealthChart(v),
      h('p', { class: 'ty-cap', text: 'Worth after each round' }),
    ),
  );
}
