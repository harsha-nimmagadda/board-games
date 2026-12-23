/** The cloth with everyone's route sewn into it, and how each side did. */
import { fitSquareGrid } from '../../board';
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { paintCloth, paintRoutes } from './art';
import type { PachisiView } from './engine';
import { SIGNS, pieceCanvas, smallCanvas } from './pieces';

export function renderResults(rc: ResultsCtx<PachisiView>): HTMLElement {
  const v = rc.view;
  const sum = (s: number) => v.pieces[s]!.reduce((a, p) => a + p, 0);
  const rest = v.names.map((_, i) => i).filter((i) => !v.winners.includes(i));
  const order = [...v.winners, ...rest.sort((a, b) => sum(b) - sum(a))];
  const cloth = smallCanvas(168, 168, 'The cloth with the furthest route of each player', (g) => {
    const grid = fitSquareGrid(168, 168, 19, {}, 6);
    paintCloth(g, grid, 5, v.arms, true);
    paintRoutes(g, grid, v.arms, v.pieces);
  });
  return h(
    'div',
    { class: 'pa-res' },
    h('figure', { class: 'pa-map' }, cloth, h('figcaption', { text: 'Furthest route of each player' })),
    h(
      'table',
      { class: 'pa-table' },
      h('thead', {}, h('tr', {}, ...['Player', 'Home', 'Caught', 'Best turn'].map((t) => h('th', { text: t })))),
      h(
        'tbody',
        {},
        ...order.map((s) =>
          h(
            'tr',
            { class: v.winners.includes(s) ? 'won' : '' },
            h('td', {}, pieceCanvas(v.arms[s]!, 24), h('div', {}, h('b', { text: rc.players[s]?.name ?? v.names[s]! }), h('span', { text: SIGNS[v.arms[s]!] }))),
            h('td', { text: `${v.pieces[s]!.filter((p) => p === 84).length} of 4` }),
            h('td', { text: String(v.captures[s]) }),
            h('td', { text: String(v.best[s]) }),
          ),
        ),
      ),
    ),
  );
}
