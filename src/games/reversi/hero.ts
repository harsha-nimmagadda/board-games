/** Start screen: the title set as a poster, with one disc caught mid-flip. */
import { h } from '../../ui/dom';

export function renderHero(): HTMLElement {
  return h(
    'div',
    { class: 'rv-hero' },
    h('div', { class: 'rv-hero-art', attrs: { 'aria-hidden': 'true' } }, ...['ink', 'bone', 'turn', 'bone', 'ink'].map((c) => h('i', { class: c }))),
    h('p', { class: 'rv-hero-title', text: 'Reversi' }),
    h('p', { class: 'rv-hero-sub', text: 'Trap a line of discs and it changes sides.' }),
  );
}
