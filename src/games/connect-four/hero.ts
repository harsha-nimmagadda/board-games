/** Start screen: the front of the booth, awning, sign and a shelf of tokens. */
import { h } from '../../ui/dom';
import { drawToken } from './art';

/** One token as a small canvas, also used on the name plates and the ticket. */
export function token(side: number, px: number, cls = ''): HTMLCanvasElement {
  const cv = h('canvas', { class: `pb-token ${cls}`, attrs: { 'aria-hidden': 'true' } });
  cv.width = cv.height = px * 2;
  const g = cv.getContext('2d');
  if (g) drawToken(g, px, px, px * 0.96, side);
  return cv;
}

export function renderHero(): HTMLElement {
  return h(
    'div',
    { class: 'pb-hero' },
    h('div', { class: 'pb-awning', attrs: { 'aria-hidden': 'true' } }),
    h('p', { class: 'pb-hero-title' }, h('span', { text: 'Four' }), h('small', { text: 'in a' }), h('span', { text: 'Row' })),
    h('div', { class: 'pb-shelf', attrs: { 'aria-hidden': 'true' } }, ...[1, 0, 0, 0, 0, 1].map((s, i) => token(s, 40, i > 0 && i < 5 ? 'lit' : ''))),
    h('p', { class: 'pb-hero-sub', text: 'Drop your tokens. Line up four to win.' }),
  );
}
