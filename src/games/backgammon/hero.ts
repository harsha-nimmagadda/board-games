/** Start screen: the lid of the inlaid box. */
import { h } from '../../ui/dom';

function lid(): string {
  const st = (x: number, y: number, r: number, c: string, n = 8, k = 0.45) => {
    let d = '';
    for (let i = 0; i < n * 2; i++) {
      const a = (i * Math.PI) / n - Math.PI / 2;
      const q = i % 2 ? r * k : r;
      d += `${i ? 'L' : 'M'}${(x + Math.cos(a) * q).toFixed(1)} ${(y + Math.sin(a) * q).toFixed(1)}`;
    }
    return `<path d="${d}z" fill="${c}"/>`;
  };
  let o = '<rect width="400" height="210" fill="#4a2318"/>';
  for (let i = 0; i < 20; i++) o += `<path d="M0 ${i * 11 + 4}q100 ${(i % 3) * 5 - 5} 200 0t200 0" stroke="#3a1a10" stroke-width="1.500" fill="none" opacity=".5"/>`;
  for (let i = 0; i < 12; i++) {
    const x = -4 + i * 34;
    o += `<path d="M${x} 0h34l-17 48z" fill="${i % 2 ? '#d9c7a4' : '#1f6e74'}"/><path d="M${x} 210h34l-17-48z" fill="${i % 2 ? '#1f6e74' : '#d9c7a4'}"/>`;
    o += st(x + 17, 16, 6, i % 2 ? '#1f6e74' : '#e0a052') + st(x + 17, 194, 6, i % 2 ? '#e0a052' : '#1f6e74');
  }
  const ck = (x: number, y: number, dark: boolean) => `<circle cx="${x}" cy="${y + 2}" r="17" fill="#1d1311" opacity=".6"/><circle cx="${x}" cy="${y}" r="16" fill="${dark ? '#33201a' : '#f7efdd'}" stroke="${dark ? '#e0a052' : '#6a4630'}" stroke-width="2"/>${dark ? st(x, y, 9, '#e0a052', 8, 0.5) : `<circle cx="${x}" cy="${y}" r="9" fill="none" stroke="#6a4630" stroke-width="1.700"/>`}`;
  o += ck(30, 31, true) + ck(64, 31, true) + ck(98, 31, true) + ck(370, 179, false) + ck(336, 179, false) + ck(302, 179, false);
  // Two halves, so that a wide, low picture keeps both rows of points
  return ['xMidYMin', 'xMidYMax'].map((a) => `<svg viewBox="0 0 400 210" preserveAspectRatio="${a} slice" aria-hidden="true">${o}</svg>`).join('');
}

export function renderHero(): HTMLElement {
  const art = h('div', { class: 'it-hero-art' });
  art.innerHTML = lid();
  return h('div', { class: 'it-hero' }, art, h('div', { class: 'it-plate' }, h('p', { class: 'it-hero-title', text: 'Backgammon' }), h('p', { class: 'it-hero-sub', text: 'Two dice, fifteen checkers, one way home.' })));
}
