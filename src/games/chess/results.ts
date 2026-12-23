/** The finished score sheet: final position, every move, and the result as it would be written down. */
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { positionCanvas } from './art';
import type { ChessView } from './engine';
import { BK, WK } from './types';

export function renderResults(rc: ResultsCtx<ChessView>): HTMLElement {
  const v = rc.view;
  const name = (seat: number) => rc.players[seat]?.name ?? v.names[seat] ?? '?';
  const white = v.whiteSeat;
  const score = v.winner === null ? '½ – ½' : v.winner === white ? '1 – 0' : '0 – 1';
  const flipped = rc.localSeats.length === 1 && rc.localSeats[0] !== white;
  const loserKing = v.winner === null ? -1 : v.board.indexOf(v.winner === white ? BK : WK);
  const rows: HTMLElement[] = [];
  for (let i = 0; i < v.sanHistory.length; i += 2) {
    rows.push(h('li', {}, h('b', { text: v.sanHistory[i]! }), h('b', { text: v.sanHistory[i + 1] ?? '' })));
  }
  const checks = v.sanHistory.filter((m) => /[+#]$/.test(m)).length;
  const fact = (n: number, one: string, many: string) => h('span', {}, h('b', { text: String(n) }), ` ${n === 1 ? one : many}`);
  return h(
    'div',
    { class: 'ch-res' },
    h('div', { class: 'ch-res-head' }, h('span', { class: 'ch-ink', text: name(white) }), h('strong', { text: score }), h('span', { class: 'ch-ink', text: name(1 - white) })),
    h('div', { class: 'ch-res-sides' }, h('span', { text: 'White' }), h('span', { text: 'Black' })),
    h(
      'div',
      { class: 'ch-res-body' },
      positionCanvas(v.board, 176, 'Final position', { flipped, mark: v.lastMove ? [v.lastMove.from, v.lastMove.to] : [], fallen: v.endReason === 'checkmate' || v.endReason === 'resign' ? loserKing : -1 }),
      rows.length ? h('ol', { class: 'ch-res-moves', attrs: { tabindex: '0', 'aria-label': 'Moves' } }, ...rows) : h('p', { class: 'dim', text: 'No moves were played.' }),
    ),
    h('div', { class: 'ch-res-facts' }, fact(Math.ceil(v.sanHistory.length / 2), 'move', 'moves'), fact(v.captured[0].length + v.captured[1].length, 'capture', 'captures'), fact(checks, 'check', 'checks')),
  );
}
