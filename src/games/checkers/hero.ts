/** Start-screen sign for the soda counter: awning, bottle and a game in progress. */
import { h } from '../../ui/dom';
import { positionCanvas } from './art';

const BOTTLE = `<svg viewBox="0 0 60 170" aria-hidden="true"><path d="M22 14h16v34c0 12 14 18 14 36v70q0 10-10 10H18q-10 0-10-10V84c0-18 14-24 14-36z" fill="#17375e"/><path d="M27 20v30c0 12-12 18-12 34v66" fill="none" stroke="#4f7fb5" stroke-width="4" stroke-linecap="round"/><path d="M8 92h44v42H8z" fill="#fff6e6"/><path d="M8 96h44M8 130h44" stroke="#9c1914" stroke-width="2.5"/><text x="30" y="119" text-anchor="middle" font-family="Shrikhand, serif" font-size="16" fill="#9c1914">Jump</text><path d="M19 5h22l3 11H16z" fill="#f2b33d" stroke="#17375e" stroke-width="2"/></svg>`;

export function renderHero(): HTMLElement {
  const b = new Array<number>(64).fill(0);
  for (const sq of [1, 3, 5, 8, 10, 14, 17, 26]) b[sq] = -1;
  for (const sq of [33, 40, 42, 46, 49, 56, 58, 62]) b[sq] = 1;
  b[28] = 2;
  b[37] = -2;
  const bottle = h('div', { class: 'ck-hero-bottle' });
  bottle.innerHTML = BOTTLE;
  return h(
    'div',
    { class: 'ck-hero' },
    h('div', { class: 'ck-awning', attrs: { 'aria-hidden': 'true' } }),
    h(
      'div',
      { class: 'ck-hero-row' },
      h('div', { class: 'ck-hero-text' }, h('p', { class: 'ck-hero-title', text: 'Checkers' }), h('p', { class: 'ck-hero-sub', text: 'Pull up a stool. Red goes first.' })),
      bottle,
      positionCanvas(b, 8, 176, 'A checkers game with bottle caps'),
    ),
  );
}
