/** The last page: the final chart, with each player's longest chain drawn on it as a constellation. */
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { drawConstellation, drawPlanet, fitChart, holeAt, paintChart, planet, planetIcon } from './art';
import { ordinal, standings, type CCView } from './engine';

export function renderResults(rc: ResultsCtx<CCView>): HTMLElement {
  const v = rc.view;
  const order = standings(v);
  const W = 236;
  const H = 268;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = h('canvas', { class: 'sa-map', attrs: { role: 'img', 'aria-label': 'Star chart with the longest chain of each player' } });
  cv.width = W * dpr;
  cv.height = H * dpr;
  const g = cv.getContext('2d');
  if (g) {
    g.scale(dpr, dpr);
    const mine = rc.localSeats.length === 1 ? rc.localSeats[0]! : 0;
    const c = fitChart(W, H, v.startPoints[mine]!);
    paintChart(g, W, H, c, v.settings.pieces, false);
    g.globalAlpha = 0.45;
    v.board.forEach((s, i) => {
      const p = holeAt(c, i);
      if (s >= 0) drawPlanet(g, p.x, p.y, c.unit * 0.33, s);
    });
    g.globalAlpha = 1;
    v.best.forEach((b, s) => {
      if (b.length < 2) return;
      drawConstellation(g, c, b, planet(s).main, 0.17);
      const p = holeAt(c, b[b.length - 1]!);
      drawPlanet(g, p.x, p.y, c.unit * 0.46, s);
    });
  }
  const name = (s: number) => rc.players[s]?.name ?? v.names[s] ?? '?';
  const top = Math.max(0, ...v.best.map((b) => b.length - 1));
  const by = v.best.flatMap((b, s) => (top && b.length - 1 === top ? [name(s)] : []));
  const fact = (label: string, value: string) => h('div', {}, h('dt', { text: label }), h('dd', { text: value }));
  return h(
    'div',
    { class: `sa-res n${v.names.length}` },
    cv,
    h(
      'div',
      { class: 'sa-figures' },
      h(
        'ol',
        { class: 'sa-places' },
        ...order.map((q) =>
          h('li', { class: q.place === 1 ? 'won' : '' }, planetIcon(q.seat, 11), h('b', { text: ordinal(q.place) }), h('span', { text: name(q.seat) }), h('i', { text: `${q.home}/${v.settings.pieces}${v.names.length > 4 ? '' : ' home'}` })),
        ),
      ),
      h(
        'dl',
        {},
        fact('Longest chain', !top ? 'None' : `${by.length > 2 ? `${by.length} players` : by.join(' and ')}, ${top} hop${top === 1 ? '' : 's'}`),
        fact('Moves by everyone', String(v.moves)),
      ),
    ),
  );
}
