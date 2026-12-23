/** The prize ticket: who won, the winning line and how many drops it took. */
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { fitCabinet, paintPosition } from './art';
import type { ConnectFourView } from './engine';
import { token } from './hero';

export function lineKind(v: ConnectFourView): string {
  const l = v.winLine;
  if (!l || l.length < 2) return 'None, cabinet full';
  const step = Math.abs(l[1]! - l[0]!);
  return `${v.connect === 5 ? 'Five' : 'Four'} ${step === 1 ? 'across' : step === v.cols ? 'upright' : 'diagonal'}`;
}

export function renderResults(rc: ResultsCtx<ConnectFourView>): HTMLElement {
  const v = rc.view;
  const W = 230;
  const H = 214;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = h('canvas', { class: 'pb-final', attrs: { role: 'img', 'aria-label': v.winLine ? 'The final cabinet with the winning line lit' : 'The final cabinet' } });
  cv.width = W * dpr;
  cv.height = H * dpr;
  const g = cv.getContext('2d');
  if (g) {
    g.scale(dpr, dpr);
    // No room is needed above the holes here
    const k = fitCabinet(W, H + 26, v.cols, v.rows, 2);
    k.y = Math.max(k.pad, (H - k.cell * (v.rows + 0.55)) / 2);
    paintPosition(g, k, v.board, v.winLine);
  }
  const won = [0, 0];
  v.board.forEach((d) => d >= 0 && won[d]!++);
  const row = (label: string, value: string) => h('div', {}, h('dt', { text: label }), h('dd', { text: value }));
  const side = (s: number) => h('p', { class: `pb-end${v.winner === s ? ' won' : ''}` }, token(s, 22), h('span', { text: rc.players[s]?.name ?? v.names[s]! }), v.winner === s ? h('b', { text: 'Wins' }) : null);
  return h(
    'div',
    { class: 'pb-ticket' },
    h('div', { class: 'pb-stub' }, cv),
    h('div', { class: 'pb-figures' }, side(0), side(1), h('dl', {}, row('Winning line', lineKind(v)), row('Drops', String(v.moves)), row('Tokens used', `${won[0]} and ${won[1]}`))),
  );
}
