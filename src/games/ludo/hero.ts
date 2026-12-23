/** Start-screen parade: the four toys on a striped tin drum. */
import { h } from '../../ui/dom';
import { toyCanvas } from './toys';

export function renderHero(): HTMLElement {
  return h(
    'div',
    { class: 'lu-hero' },
    h('p', { class: 'lu-hero-title', text: 'Ludo' }),
    h('p', { class: 'lu-hero-sub', text: 'Wind them up and race them home.' }),
    h('div', { class: 'lu-parade' }, ...[1, 2, 3, 0].map((c) => toyCanvas(c, 72))),
    h('div', { class: 'lu-drum', attrs: { 'aria-hidden': 'true' } }),
  );
}
