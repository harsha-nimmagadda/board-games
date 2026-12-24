/**
 * The bay. The canvas shows the map, boats and dice; names, cash, the story line, buttons, postcards and sealed bids
 * are DOM. Views are queued and played one after another, so a table of bots can be followed.
 */
import { TableCanvas, diceRollFrame, drawDie, reducedMotion } from '../../board';
import { closeDialogs, confirmDialog } from '../../ui/dialog';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { FLAGS, INK, PAPER, badgeEl, berth, boat, boatSize, chart, mooring, paintBay, stopAt, trail } from './art';
import { BOARD, CARDS, FINE, ISLANDS, STOPS } from './board';
import { canRaise, money, type TycoonAction, type TycoonSettings, type TycoonView } from './engine';
import { Sheets } from './sheets';
import { playBay } from './sounds';

const DICE_MS = 750;
const STEP_MS = 140;
const MAX_LAG_MS = 9000;

interface Item {
  v: TycoonView;
  at: number;
  /** The new state is on the table from here on. */
  shows: number;
  end: number;
  dice: number;
}

/** The same but for the clocks? */
const plain = (v: TycoonView): string => JSON.stringify({ ...v, timeLeftMs: 0, auction: v.auction && { ...v.auction, leftMs: 0, mine: 0 } });
const clock = (ms: number): string => `${Math.floor(Math.ceil(ms / 1000) / 60)}:${String(Math.ceil(ms / 1000) % 60).padStart(2, '0')}`;

export function createUI(ctx: UICtx<TycoonAction, TycoonSettings>): GameUI<TycoonView> {
  let shown: TycoonView | null = null;
  let last: TycoonView | null = null;
  let lastKey = '';
  let viewer: Seat | null = null;
  let canAct = false;
  let items: Item[] = [];
  let timers: ReturnType<typeof setTimeout>[] = [];
  let until = 0;
  /** Pass & play: who holds the device for a sealed bid. */
  let holder: Seat | null = null;
  let bid = 0;
  let bidKey = '';
  let answering = '';

  const free = () => performance.now() >= until - 10;
  const me = (): Seat | null => (canAct && free() && viewer !== null && shown === last ? viewer : null);
  const act = (a: TycoonAction) => {
    if (me() !== null) ctx.act(a);
  };
  const sheets = new Sheets({ view: () => shown!, me, act });

  // ---- frame

  const cards = ctx.players.map((p, s) => {
    const cash = h('b', { class: 'ty-money' });
    const el = h('button', { class: 'ty-card', attrs: { type: 'button', 'aria-label': `${p.name}: show stops` }, on: { click: () => shown && sheets.holdings(s) } }, badgeEl(s, 10), h('span', { class: 'ty-name', text: p.name }), cash);
    return { el, cash };
  });
  const story = h('p', { class: 'ty-story', attrs: { 'aria-live': 'polite' } });
  const time = h('p', { class: 'ty-time' });
  const mk = (cls: string) => h('button', { class: `ty-btn ${cls}`, attrs: { type: 'button' } });
  const stopsBtn = mk('ty-stops');
  stopsBtn.textContent = 'Stops';
  const side = mk('');
  const main = mk('main');
  const box = h('div', { class: 'ty-board' });
  const root = h('div', { class: `ty n${ctx.players.length}` }, h('div', { class: 'ty-cards' }, ...cards.map((c) => c.el)), box, h('div', { class: 'ty-foot' }, time, story, h('div', { class: 'ty-acts' }, stopsBtn, side, main)));
  ctx.mount.append(root);

  // ---- map

  const boatsAt = (v: TycoonView, stop: number, skip: Seat | null) => v.pos.flatMap((p, s) => (p === stop && !v.out[s] && s !== skip ? [s] : []));

  const draw = (g: CanvasRenderingContext2D, w: number, hgt: number, now: number) => {
    const v = shown;
    if (!v || Math.min(w, hgt) < 120) return;
    const q = chart(w, hgt);
    const size = boatSize(q);
    const it = items.find((x) => now < x.end);
    const going = it && it.v.lastMove && it.v.moves !== v.moves && now < it.shows ? it : null;
    const mv = going?.v.lastMove ?? null;
    const m = v.lastMove;
    if (m && !going && m.path.length && !m.towed && !v.over) {
      g.globalAlpha = 0.85;
      trail(g, q, [m.from, ...m.path], m.seat);
      g.globalAlpha = 1;
    }
    // The stop that is being talked about
    if (!going && (v.phase === 'buy' || v.phase === 'debt' || v.phase === 'auction')) {
      const p = mooring(q, v.auction ? v.auction.stop : v.pos[v.turn]!);
      const beat = reducedMotion() ? 0 : Math.sin(now / 260) * 1.5;
      g.beginPath();
      g.arc(p.x, p.y, size * 0.62 + beat, 0, 7);
      g.lineWidth = 3;
      g.strokeStyle = '#ffd76a';
      g.stroke();
    }
    for (let i = 0; i < STOPS; i++) {
      const here = boatsAt(v, i, mv ? mv.seat : null);
      here.forEach((s, k) => {
        const p = berth(q, i, k, here.length);
        const active = s === v.turn && !going && !v.over;
        if (active) {
          g.beginPath();
          g.ellipse(p.x, p.y + size * 0.4, size * 0.72, size * 0.24, 0, 0, 7);
          g.fillStyle = '#ffd76a';
          g.fill();
        }
        boat(g, s, p.x, p.y, size);
        if (v.held[s]) {
          // Behind bars at Customs
          g.strokeStyle = INK;
          g.lineWidth = 2;
          for (const d of [-0.3, 0, 0.3]) {
            g.beginPath();
            g.moveTo(p.x + d * size, p.y - size * 0.7);
            g.lineTo(p.x + d * size, p.y + size * 0.4);
            g.stroke();
          }
        }
      });
    }
    if (mv && going) {
      const t0 = going.at + going.dice;
      const f = Math.min(1, Math.max(0, (now - t0) / Math.max(1, going.shows - t0)));
      const stops = [mv.from, ...mv.path];
      const k = f * (stops.length - 1);
      const i = Math.min(stops.length - 2, Math.floor(k));
      const a = mooring(q, stops[Math.max(0, i)]!);
      const b = mooring(q, stops[Math.max(0, i) + 1] ?? stops[0]!);
      const e = i < 0 ? 0 : k - i;
      const x = a.x + (b.x - a.x) * e;
      const y = a.y + (b.y - a.y) * e;
      if (f > 0 && f < 1) {
        g.strokeStyle = PAPER;
        g.lineWidth = 2;
        for (let n = 1; n <= 3; n++) {
          g.globalAlpha = 0.6 - n * 0.15;
          g.beginPath();
          g.arc(x - Math.sign(b.x - a.x) * n * size * 0.3, y + size * 0.36 - Math.sign(b.y - a.y) * n * size * 0.3, size * (0.16 + n * 0.09), 0, 7);
          g.stroke();
        }
        g.globalAlpha = 1;
      }
      boat(g, mv.seat, x, y - Math.sin(f * 40) * 1.2, size * 1.25, b.x < a.x - 1);
      // The dice, thrown over the middle of the bay
      if (going.v.roll && going.dice) {
        const d = Math.max(38, Math.min(70, w * 0.13));
        going.v.roll.forEach((n, j) => {
          const fr = diceRollFrame(n, going.at + j * 50, now, DICE_MS - 200);
          drawDie(g, fr.face, w / 2 + (j ? 0.64 : -0.64) * d, hgt / 2 + fr.offsetY * d * 0.6, d, { color: PAPER, pipColor: INK, borderColor: FLAGS[mv.seat]!.color, tilt: fr.tilt + (j ? 0.09 : -0.07), scale: fr.scale });
        });
      }
    }
  };
  let painted: TycoonView | null = null;
  const pc = new TableCanvas(box, draw, (g, w, hgt) => paintBay(g, w, hgt, painted));
  void document.fonts?.ready.then(() => pc.invalidateStatic());

  // ---- over the map: postcard and sealed bids

  const over = h('div', { class: 'ty-over' });
  over.hidden = true;
  box.append(over);

  const postcard = (v: TycoonView) => {
    const c = CARDS[v.card!]!;
    const pic = h('div', { class: 'ty-pic' });
    pic.innerHTML = '<svg viewBox="0 0 80 60" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path d="M0 0h80v60H0z" fill="#f4a259"/><circle cx="56" cy="24" r="11" fill="#fff3cf"/><path d="M0 34q18-18 36-4t44 4v26H0z" fill="#5b8e7d"/><path d="M0 40h80v20H0z" fill="#0e5a73"/><path d="M22 44h24l-5 8H27z" fill="#f7f0df"/><path d="M33 42V22l13 20z" fill="#d8434e"/></svg>';
    over.className = 'ty-over ty-post';
    over.replaceChildren(pic, h('div', {}, h('h3', { text: c.title }), h('p', { text: c.text }), h('small', { text: `To ${v.names[v.turn]}` })));
  };

  const auction = (v: TycoonView) => {
    const q = v.auction!;
    const def = BOARD[q.stop]!;
    const seat = me();
    const passing = ctx.localSeats.length > 1;
    over.className = 'ty-over ty-bids';
    const waiting = q.done.flatMap((d, i) => (d || v.out[i] ? [] : [v.names[i]!]));
    const head = [
      h('h3', { text: def.name }),
      h('p', { text: `${def.island === undefined ? (def.kind === 'light' ? 'Lighthouse' : 'Yard') : ISLANDS[def.island]!.name}, price ${money(def.price!)}. The highest sealed bid gets it.` }),
    ];
    if (seat === null || q.done[seat]) {
      bidKey = '';
      const mine = !passing && q.mine !== null ? `You bid ${money(q.mine)}. ` : '';
      return over.replaceChildren(...head, h('p', { class: 'ty-wait', text: `${mine}Waiting for ${waiting.join(', ')}` }), h('small', { text: clock(q.leftMs) }));
    }
    if (passing && holder !== seat) {
      bidKey = '';
      return over.replaceChildren(
        h('h3', { text: `Pass the device to ${v.names[seat]}` }),
        h('p', { text: `A secret bid for ${def.name}. Everyone else, look away.` }),
        h('button', { class: 'ty-btn main', text: `I’m ${v.names[seat]}`, attrs: { type: 'button' }, on: { click: () => ((holder = seat), sync()) } }),
        h('small', { text: clock(q.leftMs) }),
      );
    }
    const key = `${v.turns}/${q.stop}/${seat}`;
    const left = over.querySelector('small');
    if (key === bidKey && left) return void (left.textContent = `${clock(q.leftMs)} left`);
    bidKey = key;
    const have = v.cash[seat]!;
    bid = Math.min(have, Math.round(def.price! / 20) * 10);
    const amount = h('b', { class: 'ty-bid' });
    const go = h('button', { class: 'ty-btn main', attrs: { type: 'button' }, on: { click: () => (act({ t: 'bid', amount: bid }), playBay('bid')) } });
    const set = (n: number) => {
      bid = Math.max(0, Math.min(have, n));
      amount.textContent = money(bid);
      go.textContent = bid ? `Bid ${money(bid)}` : 'No bid';
    };
    const step = (n: number) => h('button', { class: 'ty-btn', text: `${n < 0 ? '−' : '+'}${Math.abs(n)}`, attrs: { type: 'button', 'aria-label': `${n < 0 ? 'Lower' : 'Raise'} by ${Math.abs(n)}` }, on: { click: () => set(bid + n) } });
    set(bid);
    over.replaceChildren(...head, h('div', { class: 'ty-pad' }, step(-50), step(-5), amount, step(5), step(50)), h('p', { text: `${passing ? `${v.names[seat]}, you` : 'You'} have ${money(have)}.` }), h('div', { class: 'ty-acts' }, h('button', { class: 'ty-btn', text: 'No bid', attrs: { type: 'button' }, on: { click: () => act({ t: 'bid', amount: 0 }) } }), go), h('small', { text: `${clock(q.leftMs)} left` }));
  };

  // ---- cards, story and buttons

  let mainAct: (() => void) | null = null;
  let sideAct: (() => void) | null = null;
  const button = (el: HTMLButtonElement, text: string | null, on = true) => {
    el.textContent = text ?? '';
    el.style.visibility = text === null ? 'hidden' : '';
    el.disabled = !on || text === null;
  };

  const sync = () => {
    const v = shown;
    if (!v) return;
    const now = performance.now();
    const it = items.find((x) => now < x.end - 5);
    const going = !!it && now < it.shows - 5;
    const seat = me();
    const lead = going ? (it.v.lastMove?.seat ?? v.turn) : v.auction ? -1 : v.trade ? v.trade.to : v.turn;
    cards.forEach((c, s) => {
      c.cash.textContent = v.out[s] ? 'out' : money(v.cash[s]!);
      c.el.classList.toggle('active', !v.over && lead === s);
      c.el.classList.toggle('out', v.out[s]!);
    });
    time.textContent = v.timeLeftMs === null ? '' : `${clock(v.timeLeftMs)} left`;

    mainAct = sideAct = null;
    button(side, null);
    const mine = seat !== null && !v.auction && !v.trade;
    if (!mine) button(main, v.over ? 'Match over' : v.auction ? 'Sealed bids' : v.trade ? 'Trade' : canAct ? '…' : 'Wait', false);
    else if (v.phase === 'roll') {
      button(main, v.held[seat] ? 'Try a double' : 'Roll');
      mainAct = () => act({ t: 'roll' });
      if (v.held[seat] && v.passes[seat]) {
        button(side, 'Use a pass');
        sideAct = () => act({ t: 'pass' });
      } else if (v.held[seat]) {
        button(side, `Pay ${money(FINE)}`, v.cash[seat]! >= FINE);
        sideAct = () => act({ t: 'fine' });
      }
    } else if (v.phase === 'buy') {
      const price = BOARD[v.pos[seat]!]!.price!;
      button(main, `Buy ${money(price)}`, v.cash[seat]! >= price);
      mainAct = () => act({ t: 'buy' });
      button(side, v.settings.auctions ? 'Auction it' : 'Leave it');
      sideAct = () => act({ t: 'decline' });
    } else if (v.phase === 'card') {
      button(main, 'OK');
      mainAct = () => act({ t: 'card' });
    } else if (v.phase === 'debt') {
      const can = v.cash[seat]! >= v.debt!.amount;
      const lost = canRaise(v, seat) < v.debt!.amount;
      button(main, lost ? 'Give up' : `Pay ${money(v.debt!.amount)}`, can || lost);
      mainAct = lost
        ? () => void confirmDialog({ title: 'Leave the match?', text: 'Even if you sell everything you cannot pay. Your boat leaves the bay.', ok: 'Give up', cancel: 'Not yet', danger: true }).then((yes) => yes && act({ t: 'quit' }))
        : () => act({ t: 'pay' });
      if (!can && !lost) {
        button(side, 'Raise cash');
        sideAct = () => sheets.holdings(seat);
      }
    } else {
      button(main, v.doubles ? 'Roll again' : 'End turn');
      mainAct = () => act({ t: 'end' });
      if (v.owner.some((o) => o !== null)) {
        button(side, 'Trade');
        sideAct = () => sheets.trade();
      }
    }

    if (going) {
      const m = it.v.lastMove!;
      const r = it.v.roll;
      story.textContent = it.dice ? (now < it.at + it.dice - 5 ? `${v.names[m.seat]} rolls…` : `${v.names[m.seat]} rolled ${r![0]}-${r![1]}.`) : `${v.names[m.seat]} sails on…`;
    } else {
      const say = v.say.slice();
      if (mine && !say.length) say.push(`${v.names[seat]}: ${v.held[seat] ? 'held at Customs. Pay, use a pass, or try for a double.' : 'your turn to roll.'}`);
      else if (mine && v.phase === 'roll' && v.held[seat]) say.push('You are held at Customs.');
      if (v.phase === 'debt' && mine) {
        const short = v.debt!.amount - v.cash[seat]!;
        if (short > 0) say.push(canRaise(v, seat) >= v.debt!.amount ? `Raise ${money(short)} more: sell or pawn something.` : 'Selling everything would not be enough.');
      }
      if (v.phase === 'buy') {
        const at = v.pos[v.turn]!;
        if (mine && BOARD[at]!.rents) say.push(`Rent from ${money(BOARD[at]!.rents![0]!)}.`);
      }
      story.textContent = say.join(' ');
    }

    // Postcard, bids, trade offer
    const show = !going && !v.over && (v.phase === 'card' || v.phase === 'auction');
    if (!v.auction) holder = null;
    over.hidden = !show;
    if (show) v.phase === 'card' ? postcard(v) : auction(v);
    else bidKey = '';
    if (v.trade && seat === v.trade.to && !v.over) {
      const key = `${v.turns}/${v.trades}`;
      if (answering !== key) {
        answering = key;
        sheets.answer();
      }
    }
    sheets.sync();
  };

  const place = (v: TycoonView) => {
    const old = shown;
    shown = v;
    if (!painted || painted.owner.join() !== v.owner.join() || painted.level.join() !== v.level.join() || painted.pawned.join() !== v.pawned.join() || painted.pot !== v.pot) {
      painted = v;
      pc.invalidateStatic();
    }
    if (!old) return;
    let up = false;
    let down = false;
    v.cash.forEach((c, s) => {
      const d = c - old.cash[s]!;
      if (!d || v.turns < old.turns) return;
      if (d > 0) up = true;
      else down = true;
      const el = cards[s]!.el;
      el.querySelector('.ty-delta')?.remove();
      const note = h('span', { class: `ty-delta ${d > 0 ? 'up' : 'down'}`, text: `${d > 0 ? '+' : '−'}${money(Math.abs(d))}` });
      el.append(note);
      timers.push(setTimeout(() => note.remove(), 1700));
    });
    if (v.over && !old.over) playBay('end');
    else if (v.out.some((o, i) => o && !old.out[i])) playBay('out');
    else if (v.held.some((o, i) => o && !old.held[i])) playBay('customs');
    else if (v.phase === 'card' && old.phase !== 'card') playBay('card');
    else if (v.level.some((l, i) => l > old.level[i]!)) playBay('build');
    else if (old.auction && !v.auction) playBay('gavel');
    else if (old.trade && !v.trade) playBay(v.owner.join() !== old.owner.join() ? 'trade' : 'pay');
    else if (v.owner.some((o, i) => o !== null && old.owner[i] === null)) playBay('buy');
    else if (down) playBay('pay');
    else if (up) playBay('get');
    else if (v.moves !== old.moves) playBay('stop');
  };

  // ---- the queue

  const later = (when: number, fn: () => void) => {
    const ms = when - performance.now();
    if (ms < 6) fn();
    else timers.push(setTimeout(fn, ms));
  };
  const push = (v: TycoonView, mine: boolean) => {
    const now = performance.now();
    const calm = reducedMotion();
    const at = Math.max(now, until);
    const m = v.moves !== last!.moves ? v.lastMove : null;
    const dice = m?.rolled ? (calm ? 250 : DICE_MS) : 0;
    const sail = m ? (calm ? 0 : m.towed ? 700 : Math.min(12, m.path.length) * STEP_MS) : 0;
    const it: Item = { v, at, dice, shows: at + dice + sail, end: at + dice + sail + (m ? 350 : mine ? 0 : 300) };
    items = [...items.filter((x) => now < x.end), it];
    until = it.end;
    if (m) {
      later(at, () => {
        if (dice) playBay('dice');
        sync();
      });
      if (dice) later(at + dice, sync);
    }
    later(it.shows, () => {
      place(it.v);
      sync();
      pc.redraw();
    });
    later(it.end, () => {
      sync();
      pc.redraw();
    });
    pc.animate(until - now + 80);
  };
  const reset = () => {
    timers.forEach(clearTimeout);
    timers = [];
    items = [];
    until = 0;
  };

  // ---- input

  const onTap = (e: MouseEvent) => {
    const p = pc.point(e as PointerEvent);
    const i = stopAt(chart(pc.w, pc.h), p.x, p.y);
    if (i !== null && shown) sheets.stop(i);
  };
  const onKey = (e: KeyboardEvent) => {
    if (me() === null || e.repeat || document.querySelector('.modal')) return;
    const el = document.activeElement;
    if (el && el !== document.body && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(el.tagName)) return;
    if ((e.key === ' ' || e.key === 'Enter') && mainAct && !main.disabled) {
      e.preventDefault();
      mainAct();
    }
  };
  main.addEventListener('click', () => mainAct?.());
  side.addEventListener('click', () => sideAct?.());
  stopsBtn.addEventListener('click', () => shown && sheets.holdings(viewer ?? (ctx.localSeats.includes(shown.turn) ? shown.turn : ctx.localSeats[0]!)));
  pc.canvas.addEventListener('click', onTap);
  window.addEventListener('keydown', onKey);
  // The ring around the stop in question breathes
  const pulse = setInterval(() => shown && !shown.over && !document.hidden && !reducedMotion() && ['buy', 'debt', 'auction'].includes(shown.phase) && pc.redraw(), 90);

  return {
    update(v, who, can) {
      const mine = canAct;
      viewer = who;
      canAct = can && !v.over;
      const key = plain(v);
      const lag = until - performance.now();
      if (!last || v.turns < last.turns || v.moves < last.moves || (v.moves === 0 && last.moves > 0) || v.moves > last.moves + 1 || lag > MAX_LAG_MS) {
        // The first view, a rematch, or too far behind: show the present
        reset();
        if (last && v.moves < last.moves) closeDialogs();
        place(v);
      } else if (key === lastKey) {
        // Only a clock moved, or the device changed hands
        const wait = items[items.length - 1];
        if (wait && performance.now() < wait.shows) wait.v = v;
        else shown = v;
      } else push(v, mine);
      last = v;
      lastKey = key;
      sync();
      pc.redraw();
    },
    settleMs: () => Math.max(0, until - performance.now()),
    destroy() {
      reset();
      clearInterval(pulse);
      sheets.close();
      pc.canvas.removeEventListener('click', onTap);
      window.removeEventListener('keydown', onKey);
      pc.destroy();
      root.remove();
    },
  };
}
