/** Start screen: the cover of the picture book. */
import { h } from '../../ui/dom';

const COVER = `<svg viewBox="0 0 400 210" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<defs><linearGradient id="sn-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4b2e5a"/><stop offset=".55" stop-color="#1f6f5c"/><stop offset="1" stop-color="#2b8a9a"/></linearGradient></defs>
<rect width="400" height="210" fill="url(#sn-sky)"/>
<g fill="#f6c453"><circle cx="30" cy="34" r="2.500"/><circle cx="92" cy="16" r="2"/><circle cx="205" cy="14" r="2.500"/><circle cx="262" cy="30" r="2"/><circle cx="378" cy="70" r="2.500"/></g>
<g fill="#174f43"><circle cx="0" cy="62" r="34"/><circle cx="26" cy="92" r="30"/><circle cx="402" cy="104" r="36"/><circle cx="376" cy="136" r="26"/></g>
<path d="M0 184q25-12 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0v26H0z" fill="#21707e"/>
<g stroke-linecap="round" fill="none"><path d="M42 196L82 26M74 202L114 32M48 172l32 7M55 144l32 7M61 116l32 7M68 88l32 7M75 60l32 7" stroke="#5d3714" stroke-width="10"/><path d="M42 196L82 26M74 202L114 32M48 172l32 7M55 144l32 7M61 116l32 7M68 88l32 7M75 60l32 7" stroke="#d99a4e" stroke-width="5"/>
<path d="M330 52C268 66 372 100 312 124S330 172 256 190" stroke="#8f2f16" stroke-width="21"/><path d="M330 52C268 66 372 100 312 124S330 172 256 190" stroke="#e4633f" stroke-width="16"/><path d="M322 60C280 72 364 102 312 124S326 170 262 188" stroke="#f9d27a" stroke-width="7" stroke-dasharray="1 17"/></g>
<path d="M334 62v14m0-2l-5 7m5-7l5 7" stroke="#c0203a" stroke-width="3" fill="none" stroke-linecap="round"/>
<ellipse cx="334" cy="46" rx="25" ry="19" fill="#e4633f" stroke="#8f2f16" stroke-width="3"/><g fill="#fff"><circle cx="325" cy="40" r="7"/><circle cx="343" cy="40" r="7"/></g><g fill="#1c1420"><circle cx="326" cy="42" r="3.500"/><circle cx="342" cy="42" r="3.500"/></g><path d="M326 53q8 6 16 0" stroke="#8f2f16" stroke-width="2.500" fill="none" stroke-linecap="round"/>
</svg>`;

export function renderHero(): HTMLElement {
  const art = h('div', { class: 'sn-hero-art' });
  art.innerHTML = COVER;
  return h('div', { class: 'sn-hero' }, art, h('p', { class: 'sn-hero-title' }, h('span', { text: 'Snakes' }), h('small', { text: 'and' }), h('span', { text: 'Ladders' })), h('p', { class: 'sn-hero-sub', text: 'From the river bank to the lantern in the treetops.' }));
}
