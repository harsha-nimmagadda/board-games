/** The last page: the match score, how each game was won, and the pip race of the last game. */
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { SIDES, checkerIcon } from './art';
import type { BGGameResult, BGView } from './types';

const kind = (r: BGGameResult): string => (r.byDrop ? 'double refused' : r.mult === 3 ? 'backgammon' : r.mult === 2 ? 'gammon' : 'won');

/** Both sides' pips after every turn; lower is closer to home. */
function raceChart(v: BGView): SVGSVGElement {
  const W = 300;
  const H = 120;
  const top = Math.max(167, ...v.race.flat());
  const n = Math.max(1, v.race.length - 1);
  const pt = (i: number, p: number) => `${(8 + (i / n) * (W - 16)).toFixed(1)} ${(8 + (1 - p / top) * (H - 16)).toFixed(1)}`;
  const line = (s: 0 | 1) => v.race.map((q, i) => `${i ? 'L' : 'M'}${pt(i, q[s])}`).join('');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'it-chart');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Pips left for both sides after every turn');
  const grid = [50, 100, 150].map((p) => `<path d="M8 ${pt(0, p).split(' ')[1]}H${W - 8}" stroke="#8a6a52" stroke-width=".8" stroke-dasharray="2 4"/>`).join('');
  svg.innerHTML = `${grid}<path d="${line(0)}" fill="none" stroke="${SIDES[0].main}" stroke-width="3" stroke-linejoin="round"/><path d="${line(1)}" fill="none" stroke="${SIDES[1].main}" stroke-width="3" stroke-linejoin="round" stroke-dasharray="7 4"/>`;
  return svg;
}

export function renderResults(rc: ResultsCtx<BGView>): HTMLElement {
  const v = rc.view;
  const win = v.winner ?? 0;
  const name = (s: number) => rc.players[s]?.name ?? v.names[s] ?? '?';
  const match = v.targetScore > 1;
  const pips = v.race[v.race.length - 1] ?? [0, 0];
  const shown = v.log.slice(-4);
  return h(
    'div',
    { class: 'it-res' },
    h(
      'div',
      { class: 'it-score' },
      ...[0, 1].map((s) =>
        h('div', { class: `it-side${s === win ? ' won' : ''}` }, checkerIcon(s, 15), h('span', { text: name(s) }), h('b', { text: match ? String(v.scores[s]) : `${v.off[s]} off` })),
      ),
      match
        ? h(
            'ol',
            { class: 'it-games' },
            v.log.length > shown.length ? h('li', {}, h('span', { text: `${v.log.length - shown.length} earlier` })) : null,
            ...shown.map((r) => h('li', {}, h('span', { text: `Game ${r.gameNumber}: ${name(r.winner)}, ${kind(r)}` }), h('b', { text: `+${r.points}` }))),
          )
        : null,
    ),
    h(
      'div',
      { class: 'it-race' },
      h('p', { text: match ? 'The race in the last game' : 'The race' }),
      raceChart(v),
      h('dl', {}, h('div', {}, h('dt', { text: 'Loser’s pips left' }), h('dd', { text: String(pips[1 - win]) })), ...[0, 1].map((s) => h('div', {}, h('dt', { text: `Hits by ${name(s)}` }), h('dd', { text: String(v.hits[s]) })))),
    ),
  );
}
