/** Start screen: the title plate of the atlas. */
import { h } from '../../ui/dom';
import { BRASS, DEEP, IVORY, PLANETS } from './art';

function plate(): string {
  let o = '';
  for (let i = 0; i < 70; i++) o += `<circle cx="${(i * 83) % 400}" cy="${(i * 47) % 220}" r="${i % 6 ? 0.8 : 1.6}" fill="${IVORY}" opacity=".6"/>`;
  o += `<g fill="none" stroke="${BRASS}"><circle cx="200" cy="110" r="150" opacity=".5"/><circle cx="200" cy="110" r="158" opacity=".5" stroke-dasharray="2 5" stroke-width="6"/><path d="M200-22L314 176H86zM200 242L86 44H314z" opacity=".35"/></g>`;
  const line = (pts: number[][], seat: number) => {
    const p = PLANETS[seat]!;
    o += `<path d="M${pts.map((q) => q.join(' ')).join('L')}" fill="none" stroke="${BRASS}" stroke-width="2.200" stroke-linejoin="round"/>`;
    pts.forEach(([x, y], i) => {
      o += i === pts.length - 1 ? `<circle cx="${x}" cy="${y}" r="13" fill="${p.main}" stroke="${DEEP}" stroke-width="2"/><circle cx="${x! - 4}" cy="${y! - 5}" r="3.500" fill="${p.light}"/>` : `<path d="M${x} ${y! - 6}l1.800 4.200 4.200 1.800-4.200 1.800-1.800 4.200-1.800-4.200-4.200-1.800 4.200-1.800z" fill="${IVORY}"/>`;
    });
  };
  line([[22, 192], [60, 170], [48, 128], [86, 100], [62, 56]], 0);
  line([[380, 26], [340, 46], [356, 92], [318, 122], [344, 168]], 1);
  return `<svg viewBox="0 0 400 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${o}</svg>`;
}

export function renderHero(): HTMLElement {
  const art = h('div', { class: 'sa-hero-art' });
  art.innerHTML = plate();
  return h('div', { class: 'sa-hero' }, art, h('p', { class: 'sa-hero-title' }, h('span', { text: 'Chinese' }), ' ', h('span', { text: 'Checkers' })), h('p', { class: 'sa-hero-sub', text: 'Hop from star to star across the night sky.' }));
}
