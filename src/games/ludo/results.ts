/** Podium parade: who got home, with captures and sixes for each toy. */
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import type { LudoView } from './engine';
import { ANIMALS, toyCanvas } from './toys';

const PLACE = ['1st', '2nd', '3rd', '4th'];

/** Finished seats in order, then the rest by how far their toys got. */
export function standings(v: LudoView): number[] {
  const far = (s: number) => v.tokens[s]!.reduce((a, p) => a + (p === 58 ? 100 : p), 0);
  const rest = v.names.map((_, i) => i).filter((i) => !v.finished.includes(i));
  return [...v.finished, ...rest.sort((a, b) => far(b) - far(a))];
}

export function renderResults(rc: ResultsCtx<LudoView>): HTMLElement {
  const v = rc.view;
  const order = standings(v);
  const name = (s: number) => rc.players[s]?.name ?? v.names[s]!;
  const step = (s: number, place: number) =>
    h('div', { class: `lu-step p${place + 1}` }, toyCanvas(v.colors[s]!, place === 0 ? 74 : 58), h('div', { class: 'lu-block' }, h('b', { text: PLACE[place] }), h('span', { text: name(s) })));
  const top = order.slice(0, 3).map(step);
  const podium = top.length === 3 ? [top[1]!, top[0]!, top[2]!] : top;
  return h(
    'div',
    { class: 'lu-res' },
    h('div', { class: 'lu-podium' }, ...podium),
    h(
      'table',
      { class: 'lu-table' },
      h('thead', {}, h('tr', {}, ...['Player', 'Home', 'Caught', 'Sixes'].map((t) => h('th', { text: t })))),
      h(
        'tbody',
        {},
        ...order.map((s) =>
          h(
            'tr',
            {},
            h('td', {}, h('b', { text: name(s) }), h('span', { text: ANIMALS[v.colors[s]!] })),
            h('td', { text: `${v.tokens[s]!.filter((p) => p === 58).length} of ${v.settings.tokens}` }),
            h('td', { text: String(v.captures[s]) }),
            h('td', { text: String(v.sixes[s]) }),
          ),
        ),
      ),
    ),
  );
}
