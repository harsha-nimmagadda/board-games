/** The finished poster: the last position, the score in large type, and how the lead moved. */
import { fitSquareGrid } from '../../board';
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { BONE, INK, OCHRE, paintPosition } from './art';
import { countDiscs, type ReversiView } from './engine';

function canvas(w: number, hgt: number, cls: string, label: string, paint: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = h('canvas', { class: cls, attrs: { role: 'img', 'aria-label': label } });
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(hgt * dpr);
  const g = cv.getContext('2d');
  if (g) {
    g.scale(dpr, dpr);
    paint(g);
  }
  return cv;
}

/** Bars above the line while Black leads, below while White does. */
function paintLead(g: CanvasRenderingContext2D, w: number, hgt: number, lead: readonly number[]): void {
  const max = Math.max(4, ...lead.map(Math.abs));
  const mid = hgt / 2;
  const bw = w / Math.max(1, lead.length);
  lead.forEach((d, i) => {
    const len = (Math.abs(d) / max) * (mid - 3);
    const x = i * bw;
    const ww = Math.max(1, bw - (bw > 4 ? 1 : 0.4));
    if (d > 0) {
      g.fillStyle = INK;
      g.fillRect(x, mid - len, ww, len);
    } else if (d < 0) {
      g.fillStyle = INK;
      g.fillRect(x, mid, ww, len);
      g.fillStyle = BONE;
      if (ww > 2 && len > 2) g.fillRect(x + 1, mid, ww - 2, len - 1);
    }
  });
  g.fillStyle = OCHRE;
  g.fillRect(0, mid - 1, w, 2);
}

export function renderResults(rc: ResultsCtx<ReversiView>): HTMLElement {
  const v = rc.view;
  const n = countDiscs(v.board);
  const z = v.size - 1;
  const corners = [0, z, z * v.size, z * v.size + z].map((i) => v.board[i]);
  const best = [Math.max(0, ...v.lead), Math.max(0, ...v.lead.map((d) => -d))];
  const row = (label: string, a: string | number, b: string | number) => h('tr', {}, h('td', { text: String(a) }), h('th', { text: label }), h('td', { text: String(b) }));
  const side = (s: number) =>
    h('div', { class: `rv-end s${s}${n[s]! > n[1 - s]! ? ' won' : ''}` }, h('b', { text: String(n[s]) }), h('span', { text: rc.players[s]?.name ?? v.names[s]! }), h('small', { text: s ? 'White' : 'Black' }));
  return h(
    'div',
    { class: 'rv-res' },
    canvas(200, 200, 'rv-final', 'The final board', (g) => paintPosition(g, fitSquareGrid(200, 200, v.size, {}, 3), v.board)),
    h(
      'div',
      { class: 'rv-figures' },
      h('div', { class: 'rv-score' }, side(0), side(1)),
      h('table', { class: 'rv-table' }, row('Corners', corners.filter((c) => c === 0).length, corners.filter((c) => c === 1).length), row('Biggest lead', best[0] ? `+${best[0]}` : '–', best[1] ? `+${best[1]}` : '–')),
      h('figure', { class: 'rv-lead' }, canvas(300, 58, '', 'The lead after each move', (g) => paintLead(g, 300, 58, v.lead)), h('figcaption', {}, h('span', { text: 'Black ahead above the line, White below' }))),
    ),
  );
}
