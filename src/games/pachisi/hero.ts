/** Start screen: a rolled-out banner with four pieces and a scatter of shells. */
import { h } from '../../ui/dom';
import { drawShell, pieceCanvas, smallCanvas } from './pieces';

const shells = (flip: boolean) =>
  smallCanvas(84, 58, '', (g) => {
    const spots = [[20, 18, 0.5, 1], [47, 14, -0.4, 0], [68, 28, 1.2, 1], [30, 42, -0.9, 0], [56, 44, 0.2, 1]] as const;
    for (const [x, y, a, up] of spots) drawShell(g, flip ? 84 - x : x, y, 12, flip ? -a : a, !!up);
  });

export function renderHero(): HTMLElement {
  return h(
    'div',
    { class: 'pa-hero' },
    h(
      'div',
      { class: 'pa-cloth' },
      h('p', { class: 'pa-hero-title', text: 'Pachisi' }),
      h('p', { class: 'pa-hero-sub', text: 'Throw the shells and race around the cloth.' }),
      h('div', { class: 'pa-hero-row' }, shells(false), h('div', { class: 'pa-hero-pieces' }, ...[0, 1, 2, 3].map((a) => pieceCanvas(a, 42))), shells(true)),
    ),
  );
}
