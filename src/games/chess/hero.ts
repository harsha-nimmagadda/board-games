/** Start-screen poster: the hall's announcement, with a position from the opening round. */
import { h } from '../../ui/dom';
import { loadFen } from './chess';
import { positionCanvas } from './art';

const CLOCK = `<svg viewBox="0 0 120 70" aria-hidden="true"><path d="M6 66V20q0-8 8-8h92q8 0 8 8v46z" fill="#c9a24b" stroke="#14201c" stroke-width="2.5"/><path d="M30 12V5h16v7M74 12V8h16v4" fill="#14201c"/><g fill="#fffaf0" stroke="#14201c" stroke-width="2.5"><circle cx="36" cy="40" r="19"/><circle cx="84" cy="40" r="19"/></g><path d="M36 40V27M36 40l8 5M84 40V26M84 40l-8-6" stroke="#14201c" stroke-width="2.5" stroke-linecap="round"/><path d="M84 21l5 7h-6z" fill="#c0392b"/></svg>`;

export function renderHero(): HTMLElement {
  const pos = loadFen('r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N2N2/PP2BPPP/R1BQ1RK1 w - - 0 9');
  const clock = h('div', { class: 'ch-hero-clock' });
  clock.innerHTML = CLOCK;
  return h(
    'div',
    { class: 'ch-hero' },
    h('div', { class: 'ch-hero-text' }, h('p', { class: 'ch-hero-title', text: 'Chess' }), h('p', { class: 'ch-hero-sub', text: 'Quiet in the hall, please. White to move.' }), clock),
    positionCanvas(Array.from(pos.board), 184, 'A chess position from the opening'),
  );
}
