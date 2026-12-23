/** The chalk scoreboard: points for both sides, who had the queen, and the best shot of the match played again. */
import { reducedMotion } from '../../board';
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { CHALK, Stamps, WOOD, fitTable, manIcon, paintTable, seen } from './art';
import { seatTeam, sideName, teamColor, type BestShot, type CarromView } from './engine';
import { POCKETS, POCKET_R } from './physics';
import { film, spot } from './take';

const MAP = 220;

/** The shot as a still with the path of everything that went in, then once as a film. Tap to see it again. */
function bestShot(b: BestShot, label: string): HTMLElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const make = () => {
    const c = h('canvas', {});
    c.width = c.height = MAP * dpr;
    c.getContext('2d')?.scale(dpr, dpr);
    return c;
  };
  const cv = make();
  const bare = make();
  const g = cv.getContext('2d');
  const s = bare.getContext('2d');
  const btn = h('button', { class: 'cc-replay', attrs: { type: 'button', 'aria-label': `${label}. Play it again` } }, cv, h('span', { text: '▶ Again' }));
  if (!g || !s) return btn;
  const t = fitTable(MAP, MAP);
  paintTable(s, t);
  const take = film(b.beforePieces, b.strike, b.side);
  const turn = (-b.side * Math.PI) / 2;
  const stamps = new Stamps();
  const last = take.bodies.length - 1;
  const end = take.ms + 500;

  const paint = (ms: number, paths: boolean) => {
    g.drawImage(bare, 0, 0, MAP, MAP);
    const at = (i: number, u: number) => {
      const p = spot(take, i, u);
      return seen(t, p.x, p.y, turn);
    };
    if (paths) {
      take.bodies.forEach((q, i) => {
        if (i !== last && q.pocket < 0) return;
        g.beginPath();
        for (let u = 0; u <= Math.min(take.ms, q.sunkAt); u += 16) {
          const p = at(i, u);
          g.lineTo(p.x, p.y);
        }
        g.lineJoin = 'round';
        g.strokeStyle = WOOD;
        g.lineWidth = 3.5;
        g.stroke();
        g.strokeStyle = i === last ? CHALK : '#ffd76e';
        g.lineWidth = 1.8;
        g.stroke();
      });
      for (const q of take.bodies) {
        if (q.pocket < 0) continue;
        const c = seen(t, POCKETS[q.pocket]!.x, POCKETS[q.pocket]!.y, turn);
        g.beginPath();
        g.arc(c.x, c.y, POCKET_R * t.size * 1.3, 0, Math.PI * 2);
        g.strokeStyle = '#ffd76e';
        g.lineWidth = 2;
        g.stroke();
      }
    }
    take.bodies.forEach((q, i) => {
      if (ms >= q.sunkAt) return;
      const p = at(i, ms);
      stamps.put(g, p.x, p.y, q.kind, t.size);
    });
  };
  let from = 0;
  const step = (now: number) => {
    if (!cv.isConnected) return;
    const ms = now - from;
    if (ms >= end) return paint(0, true);
    paint(Math.max(0, ms), false);
    requestAnimationFrame(step);
  };
  const play = () => {
    if (reducedMotion()) return;
    const idle = performance.now() - from > end;
    from = performance.now() + 350;
    if (idle || from < 1) requestAnimationFrame(step);
  };
  paint(0, true);
  btn.addEventListener('click', play);
  from = -1e9;
  setTimeout(() => cv.isConnected && play(), 700);
  return btn;
}

export function renderResults(rc: ResultsCtx<CarromView>): HTMLElement {
  const v = rc.view;
  const name = (s: number) => rc.players[s]?.name ?? v.names[s] ?? '?';
  const seats = v.names.map((_, i) => i);
  const queens = ([0, 1] as const).map((t) => v.boards.filter((b) => b.queen === t).length);
  const total = (list: number[], t: 0 | 1) => seats.reduce((a, s) => (seatTeam(s) === t ? a + list[s]! : a), 0);

  const side = (t: 0 | 1) => {
    const won = v.winningTeam === t;
    const queen = queens[t]!;
    return h(
      'div',
      { class: `cc-side${won ? ' won' : ''}` },
      h('p', { class: 'cc-side-head' }, manIcon(teamColor(t), 24), h('span', { text: sideName(t) })),
      h('p', { class: 'cc-side-names', text: seats.filter((s) => seatTeam(s) === t).map(name).join(' & ') }),
      h('p', { class: 'cc-side-points', text: String(v.teamScores[t]) }),
      h('p', { class: 'cc-side-queen' }, queen ? manIcon('queen', 18) : null, h('span', { text: queen ? (queen > 1 ? `Queen, ${queen} times` : 'Had the queen') : 'No queen' })),
    );
  };
  const row = (label: string, list: number[]) => h('tr', {}, h('td', { text: String(total(list, 0)) }), h('th', { text: label, attrs: { scope: 'row' } }), h('td', { text: String(total(list, 1)) }));
  const boards =
    v.boards.length > 1
      ? v.boards.slice(-5).map((b, i, a) =>
          h('tr', {}, h('td', { text: b.by === 0 ? `+${b.points}` : '–' }), h('th', { text: `Board ${v.board - a.length + i + 1}`, attrs: { scope: 'row' } }), h('td', { text: b.by === 1 ? `+${b.points}` : '–' })),
        )
      : [];
  const b = v.best;
  const what = b ? [b.own ? `${b.own === 1 ? 'a' : b.own} ${teamColor(seatTeam(b.seat))} piece${b.own === 1 ? '' : 's'}` : '', b.queen ? 'the queen' : ''].filter(Boolean).join(' and ') : '';
  const caption = b ? `Best shot: ${name(b.seat)} sank ${what}` : '';
  return h(
    'div',
    { class: 'cc-res' },
    h('div', { class: 'cc-chalk' }, h('div', { class: 'cc-sides' }, side(0), side(1)), h('table', {}, h('tbody', {}, ...boards, row('Shots', v.shots), row('Sunk', v.sunk), row('Fouls', v.fouls)))),
    b ? h('figure', { class: 'cc-best' }, bestShot(b, caption), h('figcaption', { text: caption })) : null,
  );
}
