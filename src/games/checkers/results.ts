/** The bill: caps each side won, the longest jump, kings made, and the final position. */
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { SIDE, capRow, positionCanvas } from './art';
import type { CheckersView } from './engine';
import { countPieces, initialPieceCount } from './rules';

const jumps = (m: string) => m.split('x').length - 1;

export function renderResults(rc: ResultsCtx<CheckersView>): HTMLElement {
  const v = rc.view;
  const start = initialPieceCount(v.size);
  const left = countPieces(v.board);
  const row = (seat: 0 | 1) => {
    const own = v.log.filter((_, i) => i % 2 === seat);
    const won = start - (seat === 0 ? left.s1 : left.s0);
    const best = Math.max(0, ...own.map(jumps));
    const kings = own.filter((m) => m.endsWith('K')).length;
    return h(
      'section',
      { class: 'ck-bill-row' },
      h('div', { class: 'ck-bill-name' }, h('b', { text: rc.players[seat]?.name ?? v.names[seat] }), h('span', { text: SIDE[seat] }), v.winner === seat ? h('em', { text: 'Winner' }) : null),
      won ? capRow(new Array<number>(won).fill(seat === 0 ? -1 : 1), 250, 26, `${won} caps won`) : h('p', { class: 'ck-none', text: 'No caps won' }),
      h('p', { class: 'ck-bill-facts' }, h('b', { text: String(won) }), won === 1 ? ' cap' : ' caps', ' · longest jump ', h('b', { text: String(best) }), ' · kings made ', h('b', { text: String(kings) })),
    );
  };
  const flipped = rc.localSeats.length === 1 && rc.localSeats[0] === 1;
  return h(
    'div',
    { class: 'ck-bill' },
    positionCanvas(v.board, v.size, 150, 'Final position', flipped),
    h('div', { class: 'ck-bill-rows' }, row(0), row(1)),
  );
}
