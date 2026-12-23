/** Start screen: the corner of the table, with the lamp on and the first shot lined up. */
import { h } from '../../ui/dom';
import { CHALK, GREEN, PLY, RED, WOOD } from './art';

const man = (x: number, y: number, k: 'w' | 'b' | 'q') => {
  const base = `<circle cx="${x + 1}" cy="${y + 3}" r="13" fill="#000" opacity=".3"/><circle cx="${x}" cy="${y}" r="12.500" fill="${k === 'w' ? CHALK : k === 'b' ? '#33221a' : RED}" stroke="${k === 'q' ? '#6d0f16' : k === 'b' ? '#120a06' : '#8a6a3f'}" stroke-width="1.800"/>`;
  if (k === 'w') return `${base}<circle cx="${x}" cy="${y}" r="6.800" fill="none" stroke="#a47c48" stroke-width="1.500"/><circle cx="${x}" cy="${y}" r="1.900" fill="#a47c48"/>`;
  if (k === 'b') return base + [0, 1, 2, 3, 4, 5].map((i) => `<circle cx="${(x + Math.cos((i * Math.PI) / 3) * 6.6).toFixed(1)}" cy="${(y + Math.sin((i * Math.PI) / 3) * 6.6).toFixed(1)}" r="1.500" fill="#dcc7a4"/>`).join('');
  return `${base}<path d="M${x} ${y - 8}l2.200 5 5.400.500-4.100 3.600 1.200 5.300-4.700-2.800-4.700 2.800 1.200-5.300-4.100-3.600 5.400-.500z" fill="#ffe9b8"/>`;
};

function scene(): string {
  let o = `<defs><radialGradient id="ccLamp" cx=".5" cy=".1" r=".95"><stop offset="0" stop-color="#fff3cf"/><stop offset=".45" stop-color="${PLY}"/><stop offset="1" stop-color="#a9803f"/></radialGradient></defs>`;
  o += `<rect width="400" height="220" fill="url(#ccLamp)"/>`;
  o += `<path d="M0 0H400V14H0z" fill="${WOOD}"/><path d="M0 14H400" stroke="#6b4226" stroke-width="3"/>`;
  for (const x of [16, 384]) o += `<circle cx="${x}" cy="30" r="26" fill="#6b4226"/><circle cx="${x}" cy="30" r="22" fill="#120b07"/>`;
  o += `<g stroke="${WOOD}" fill="none"><path d="M70 184H330" stroke-width="3"/><path d="M70 202H330" stroke-width="1.500"/></g>`;
  for (const x of [70, 330]) o += `<circle cx="${x}" cy="193" r="10" fill="${RED}" stroke="${WOOD}" stroke-width="1.500"/><circle cx="${x}" cy="193" r="4" fill="${PLY}"/>`;
  o += `<path d="M262 193L333 96" stroke="#fff" stroke-width="13" opacity=".35" stroke-linecap="round"/><path d="M262 193L333 96" stroke="${WOOD}" stroke-width="2" stroke-dasharray="6 6"/><path d="M344 84L372 46" stroke="${RED}" stroke-width="2.500" stroke-dasharray="4 5"/>`;
  o += man(341, 87, 'w') + man(38, 92, 'b') + man(66, 148, 'w') + man(105, 40, 'b') + man(296, 42, 'b') + man(24, 150, 'q') + man(376, 148, 'b');
  o += `<circle cx="263" cy="196" r="17" fill="#000" opacity=".3"/><circle cx="262" cy="193" r="16.500" fill="#fffaf0" stroke="${WOOD}" stroke-width="2"/><circle cx="262" cy="193" r="11.500" fill="none" stroke="${GREEN}" stroke-width="3.500"/><circle cx="262" cy="193" r="4" fill="#2f5a41"/>`;
  return `<svg viewBox="0 0 400 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${o}</svg>`;
}

export function renderHero(): HTMLElement {
  const art = h('div', { class: 'cc-hero-art' });
  art.innerHTML = scene();
  return h('div', { class: 'cc-hero' }, art, h('p', { class: 'cc-hero-title', text: 'Carrom' }), h('p', { class: 'cc-hero-sub', text: 'Powder down, lamp on.' }));
}
