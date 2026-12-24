/** Start screen: a travel poster for Solis Bay. */
import { h } from '../../ui/dom';

const sailboat = (x: number, y: number, s: number, c: string) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-13 3h27l-5 8h-17z" fill="#0a2a35" stroke="#f7f0df" stroke-width="1.5"/><path d="M-10 1q-2-14 7-19 15 4 15 19z" fill="${c}" stroke="#f7f0df" stroke-width="1.5"/></g>`;
const hut = (x: number, y: number, s: number, c: string) =>
  `<g transform="translate(${x} ${y}) scale(${s})" stroke="#0a2a35" stroke-width="1.2"><path d="M-6-8H6V0H-6z" fill="#fffaf0"/><path d="M-8-8 0-16 8-8z" fill="${c}"/></g>`;

function poster(): string {
  let waves = '';
  for (let i = 0; i < 16; i++) waves += `<path d="M${(i * 83) % 390} ${116 + ((i * 29) % 92)}q6-5 12 0t12 0" stroke="#5fa3b5" stroke-width="1.6" fill="none"/>`;
  return `<svg viewBox="0 0 400 210" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
<rect width="400" height="210" fill="#f8d9a0"/><path d="M0 0h400v70H0z" fill="#f4a259"/><path d="M0 40h400v24H0z" fill="#f6b878"/>
<circle cx="306" cy="78" r="31" fill="#fff3cf"/>
<path d="M0 108q40-44 92-34t70 34z" fill="#5b8e7d"/><path d="M230 108q30-28 78-22t92 22z" fill="#bc4b51"/>
<path d="M0 106h400v104H0z" fill="#0e5a73"/>${waves}
<path d="M-10 196C70 150 120 210 190 172s120-60 220-30" fill="none" stroke="#f7f0df" stroke-width="7"/><path d="M-10 196C70 150 120 210 190 172s120-60 220-30" fill="none" stroke="#0a3947" stroke-width="1.6" stroke-dasharray="5 6"/>
${hut(48, 88, 1.1, '#d8434e')}${hut(66, 84, 1.4, '#f2c230')}${hut(88, 86, 1.1, '#6f4aa8')}${hut(300, 92, 1, '#f2c230')}${hut(316, 94, 1.1, '#8fcbe4')}
<g transform="translate(76 0)"><path d="M268 104h12l-2-30h-8z" fill="#fffaf0" stroke="#0a2a35" stroke-width="1.2"/><path d="M269 92h10l-1-8h-8z" fill="#d8434e"/><path d="M267 74l7-9 7 9z" fill="#d8434e" stroke="#0a2a35" stroke-width="1.2"/></g>
${sailboat(52, 170, 1.5, '#d8434e')}${sailboat(336, 146, 1.4, '#f2c230')}${sailboat(214, 124, 0.8, '#f7f0df')}
</svg>`;
}

export function renderHero(): HTMLElement {
  const art = h('div', { class: 'ty-hero-art' });
  art.innerHTML = poster();
  return h('div', { class: 'ty-hero' }, art, h('div', { class: 'ty-plate' }, h('p', { class: 'ty-hero-title', text: 'Tycoon' }), h('p', { class: 'ty-hero-sub', text: 'Six islands, one ferry line' })));
}
