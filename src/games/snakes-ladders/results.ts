/** The last page: the winner's route on the board, everyone's place, the biggest climb and the worst bite. */
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { CORAL, INK, critterIcon, drawCritter, fitTrail, paintBoard, snakeName, squarePoint } from './art';
import { highlights, ordinal, standings, type SLView } from './engine';

export function renderResults(rc: ResultsCtx<SLView>): HTMLElement {
  const v = rc.view;
  const win = v.finished[0] ?? 0;
  const W = 250;
  const H = 274;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = h('canvas', { class: 'sn-map', attrs: { role: 'img', 'aria-label': `The route ${v.names[win]} took` } });
  cv.width = W * dpr;
  cv.height = H * dpr;
  const g = cv.getContext('2d');
  if (g) {
    g.scale(dpr, dpr);
    const t = fitTrail(W, H, 2);
    paintBoard(g, t, v.jumps);
    g.fillStyle = 'rgba(253, 246, 223, .45)';
    g.fillRect(t.x, t.y, t.size, t.size);
    const pts = [0, ...v.routes[win]!].map((sq) => squarePoint(t, sq, win));
    g.lineJoin = g.lineCap = 'round';
    for (const [w, c] of [[5, '#fffdf0'], [2.6, CORAL]] as const) {
      g.beginPath();
      pts.forEach((p) => g.lineTo(p.x, p.y));
      g.lineWidth = w;
      g.strokeStyle = c;
      g.stroke();
    }
    g.fillStyle = INK;
    for (const p of pts) {
      g.beginPath();
      g.arc(p.x, p.y, 2.4, 0, Math.PI * 2);
      g.fill();
    }
    const end = pts[pts.length - 1]!;
    drawCritter(g, end.x, end.y, t.cell * 0.5, win);
  }
  const name = (s: number) => rc.players[s]?.name ?? v.names[s] ?? '?';
  let climb = { by: -1, from: 0, to: 0 };
  let bite = { by: -1, from: 0, to: 0 };
  v.routes.forEach((q, s) => {
    const best = highlights(q, v.jumps);
    if (best.climb && best.climb.to - best.climb.from > climb.to - climb.from) climb = { by: s, ...best.climb };
    if (best.bite && best.bite.from - best.bite.to > bite.from - bite.to) bite = { by: s, ...best.bite };
  });
  const fact = (label: string, value: string) => h('div', {}, h('dt', { text: label }), h('dd', { text: value }));
  return h(
    'div',
    { class: `sn-res n${v.names.length}` },
    cv,
    h(
      'div',
      { class: 'sn-figures' },
      h(
        'ol',
        { class: 'sn-places' },
        ...standings(v).map((q) =>
          h('li', { class: q.seat === win ? 'won' : '' }, critterIcon(q.seat, 20), h('b', { text: ordinal(q.place) }), h('span', { text: name(q.seat) }), h('i', { text: v.positions[q.seat] === 100 ? `${v.rolls[q.seat]} rolls` : v.positions[q.seat] ? `on ${v.positions[q.seat]}` : 'at start' })),
        ),
      ),
      h(
        'dl',
        {},
        fact('Biggest climb', climb.by < 0 ? 'None' : `${name(climb.by)}, ${climb.from} to ${climb.to}`),
        fact('Worst bite', bite.by < 0 ? 'None' : `${name(bite.by)}, ${bite.from} to ${bite.to}`),
        bite.by < 0 ? null : fact('Bitten by', snakeName(v.jumps, bite.from)),
      ),
    ),
  );
}
