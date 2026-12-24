/** Dialogs: one stop's papers, a player's stops, writing a trade and answering one. They follow the match while open. */
import { openModal, type ModalHandle } from '../../ui/dialog';
import { h } from '../../ui/dom';
import type { Seat } from '../types';
import { badgeEl } from './art';
import { BOARD, DUES, FINE, ISLANDS, LEVELS, LIGHT_RENT, OWNABLE, SALARY, YARD_RENT, buildCost, loanOf } from './board';
import { MAX_TRADES, canBuild, canPawn, canRedeem, canSell, isClear, money, netWorth, ownsIsland, redeemCost, rentAt, type Bundle, type TycoonAction, type TycoonView } from './engine';

export interface Desk {
  view(): TycoonView;
  /** The seat that may act on this device now, or null. */
  me(): Seat | null;
  act(a: TycoonAction): void;
}

const btn = (text: string, go: () => void, cls = '', on = true): HTMLButtonElement => {
  const b = h('button', { class: `btn small ${cls}`, text, attrs: { type: 'button' }, on: { click: go } });
  b.disabled = !on;
  return b;
};
const tint = (stop: number): string => ISLANDS[BOARD[stop]!.island ?? -1]?.color ?? '#b8d4d6';

export const TELL: Partial<Record<string, (v: TycoonView) => string>> = {
  home: (v) => `Collect $${SALARY} each time you pass${v.settings.doubleHome ? `, and $${SALARY * 2} if you stop here` : ''}.`,
  card: () => 'Stop here to get a postcard. It may bring money, a bill or a detour.',
  dues: () => `Stop here and you pay $${DUES}.`,
  customs: () => `Nothing happens if you just stop here. If you are held: pay $${FINE}, use a pass, or roll a double within three tries.`,
  sandbar: (v) => (v.settings.sandbarPot ? `Fees and fines collect here. Stop here to take the pot: ${money(v.pot)} now.` : 'A quiet place. Nothing happens here.'),
  patrol: () => 'Stop here and you are taken to Customs.',
};

export class Sheets {
  private open: { modal: ModalHandle; draw: () => void } | null = null;
  constructor(private desk: Desk) {}

  /** After every change on the board. */
  sync(): void {
    if (this.open && !this.open.modal.closed) this.open.draw();
  }
  close(): void {
    this.open?.modal.close();
    this.open = null;
  }
  private show(title: string, cls: string, draw: (m: ModalHandle) => void): void {
    this.close();
    const modal = openModal({ title, variant: `ty-sheet ${cls}`, transient: true });
    const entry = { modal, draw: () => draw(modal) };
    this.open = entry;
    draw(modal);
  }

  private tools(v: TycoonView, i: number): HTMLElement[] {
    const me = this.desk.me();
    if (me === null || v.owner[i] !== me || v.turn !== me) return [];
    const act = (t: 'build' | 'sell' | 'pawn' | 'redeem') => () => this.desk.act({ t, stop: i });
    const out: HTMLElement[] = [];
    const manage = v.phase === 'manage';
    if (manage || v.phase === 'debt' || v.phase === 'buy') {
      if (manage && canBuild(v, me, i)) out.push(btn(`Build ${LEVELS[v.level[i]! + 1]} ${money(buildCost(i))}`, act('build'), 'primary'));
      if (canSell(v, me, i)) out.push(btn(`Sell ${LEVELS[v.level[i]!]} +${money(buildCost(i) / 2)}`, act('sell')));
      if (canPawn(v, me, i)) out.push(btn(`Pawn +${money(loanOf(i))}`, act('pawn')));
      if (manage && v.pawned[i]) out.push(btn(`Buy back ${money(redeemCost(i))}`, act('redeem'), '', canRedeem(v, me, i)));
    }
    return out;
  }

  stop(i: number): void {
    const def = BOARD[i]!;
    this.show(def.name, 'small', (m) => {
      const v = this.desk.view();
      if (!def.price) return m.setBody(h('p', { text: TELL[def.kind]?.(v) ?? '' }));
      const o = v.owner[i];
      const isle = def.island === undefined ? null : ISLANDS[def.island]!;
      const rows: [string, string, boolean][] = [];
      const lv = v.level[i]!;
      if (isle) {
        const whole = o !== null && o !== undefined && ownsIsland(v.owner, o, def.island!);
        rows.push(['Rent', money(def.rents![0]!), !lv && !whole], ['With the whole island', money(def.rents![0]! * 2), !lv && whole]);
        for (let k = 1; k <= 4; k++) rows.push([`With ${LEVELS[k]}`, money(def.rents![k]!), lv === k]);
      } else if (def.kind === 'light') LIGHT_RENT.forEach((r, k) => rows.push([`${k + 1} lighthouse${k ? 's' : ''}`, money(r), rentAt(v, i, 1) === r]));
      else YARD_RENT.forEach((r, k) => rows.push([k ? 'Both yards' : 'One yard', `${r} × dice`, rentAt(v, i, 1) === r]));
      const known = o !== null && o !== undefined;
      m.setBody([
        h('div', { class: 'ty-papers' }, h('i', { attrs: { style: `background:${tint(i)}` } }), h('span', { text: isle ? isle.name : def.kind === 'light' ? 'Lighthouse' : 'Yard' }), h('b', { text: money(def.price) })),
        h('p', { class: 'ty-owner' }, known ? badgeEl(o, 9) : null, known ? ` ${v.names[o]} owns it${v.pawned[i] ? ', but it is pawned: no rent' : ''}.` : 'Nobody owns it yet.'),
        h('table', { class: 'ty-table' }, ...rows.map(([a, b, now]) => h('tr', { class: known && !v.pawned[i] && now ? 'won' : '' }, h('td', { text: a }), h('td', { text: b })))),
        isle ? h('p', { class: 'dim', text: `Each building costs ${money(isle.build)}. Own the whole island first.` }) : null,
      ]);
      m.setFooter(this.tools(v, i));
    });
  }

  holdings(seat: Seat): void {
    this.show(`${this.desk.view().names[seat]}’s stops`, '', (m) => {
      const v = this.desk.view();
      const list = OWNABLE.filter((i) => v.owner[i] === seat);
      const passes = v.passes[seat]!;
      m.setBody([
        h('p', { class: 'ty-sum', text: `${money(v.cash[seat]!)} in cash, worth ${money(netWorth(v, seat))} in all${passes ? `, ${passes} Customs pass${passes > 1 ? 'es' : ''}` : ''}.` }),
        list.length ? null : h('p', { text: 'No stops yet.' }),
        ...list.map((i) => {
          const def = BOARD[i]!;
          const state = v.pawned[i] ? 'pawned' : def.kind === 'yard' ? `rent ${rentAt(v, i, 1)} × dice` : `rent ${money(rentAt(v, i, 7))}${v.level[i] ? `, ${LEVELS[v.level[i]!]}` : ''}`;
          return h(
            'div',
            { class: 'ty-row' },
            h('i', { attrs: { style: `background:${tint(i)}` } }),
            h('button', { class: 'ty-link', attrs: { type: 'button' }, on: { click: () => this.stop(i) } }, h('b', { text: def.name }), h('span', { text: state })),
            h('div', { class: 'ty-tools' }, ...this.tools(v, i)),
          );
        }),
      ]);
    });
  }

  trade(): void {
    const v0 = this.desk.view();
    const from = v0.turn;
    const others = v0.names.map((_, i) => i).filter((i) => i !== from && !v0.out[i]);
    let to = others.find((o) => v0.owner.includes(o)) ?? others[0]!;
    let cash = 0; // more than 0: you add it; less: you ask for it
    const give = new Set<number>();
    const get = new Set<number>();
    this.show('Offer a trade', '', (m) => {
      const v = this.desk.view();
      if (v.phase !== 'manage' || v.turn !== from || v.out[to]) return this.close();
      cash = Math.max(-v.cash[to]!, Math.min(v.cash[from]!, cash));
      const redraw = () => this.open?.draw();
      const list = (seat: Seat, set: Set<number>) => {
        const all = OWNABLE.filter((i) => v.owner[i] === seat);
        for (const i of [...set]) if (!isClear(v, seat, i)) set.delete(i);
        if (!all.length) return h('p', { class: 'dim', text: 'No stops' });
        return h(
          'div',
          { class: 'ty-picks' },
          ...all.map((i) => {
            const free = isClear(v, seat, i);
            const b = h('button', { class: `ty-pick${set.has(i) ? ' on' : ''}`, attrs: { type: 'button', 'aria-pressed': String(set.has(i)) }, on: { click: () => (set.has(i) ? set.delete(i) : set.add(i), redraw()) } }, h('i', { attrs: { style: `background:${tint(i)}` } }), h('span', { text: BOARD[i]!.name }), h('small', { text: !free ? 'has buildings' : v.pawned[i] ? 'pawned' : money(BOARD[i]!.price!) }));
            b.disabled = !free;
            return b;
          }),
        );
      };
      const step = (n: number) => btn(`${n > 0 ? '+' : '−'}${Math.abs(n)}`, () => ((cash += n), redraw()));
      m.setBody([
        others.length > 1
          ? h('div', { class: 'ty-to' }, ...others.map((o) => h('button', { class: `ty-pick${o === to ? ' on' : ''}`, attrs: { type: 'button', 'aria-pressed': String(o === to) }, on: { click: () => ((to = o), get.clear(), redraw()) } }, badgeEl(o, 8), h('span', { text: v.names[o]! }))))
          : null,
        h('div', { class: 'ty-two' }, h('div', {}, h('h3', { text: 'You give' }), list(from, give)), h('div', {}, h('h3', { text: `${v.names[to]} gives` }), list(to, get))),
        h('div', { class: 'ty-cash' }, step(-100), step(-10), h('b', { text: cash > 0 ? `You add ${money(cash)}` : cash < 0 ? `You ask ${money(-cash)}` : 'No cash' }), step(10), step(100)),
      ]);
      const send = () => {
        const a: TycoonAction = { t: 'offer', to, give: { cash: Math.max(0, cash), stops: [...give] }, get: { cash: Math.max(0, -cash), stops: [...get] } };
        this.close();
        this.desk.act(a);
      };
      m.setFooter([h('p', { class: 'dim ty-left', text: v.trades ? `${MAX_TRADES - v.trades} offers left this turn` : '' }), btn(`Offer to ${v.names[to]}`, send, 'primary', give.size + get.size > 0 && v.trades < MAX_TRADES)]);
    });
  }

  /** The other side's answer; it cannot be put off. */
  answer(): void {
    const t = this.desk.view().trade!;
    this.close();
    const v = this.desk.view();
    const side = (title: string, b: Bundle, back: Seat) =>
      h('div', {}, h('h3', { text: title }), b.cash ? h('p', { class: 'ty-big', text: money(b.cash) }) : null, ...b.stops.map((i) => {
        const g = BOARD[i]!.island;
        const others = g === undefined ? 0 : ISLANDS[g]!.stops.filter((k) => k !== i && (v.owner[k] === back || t.give.stops.includes(k) || t.get.stops.includes(k))).length;
        return h('div', { class: 'ty-row' }, h('i', { attrs: { style: `background:${tint(i)}` } }), h('div', { class: 'ty-link' }, h('b', { text: BOARD[i]!.name }), h('span', { text: others === 2 ? `makes ${ISLANDS[g!]!.name} whole` : `${v.pawned[i] ? 'pawned, ' : ''}price ${money(BOARD[i]!.price!)}` })));
      }), b.cash || b.stops.length ? null : h('p', { class: 'dim', text: 'Nothing' }));
    const reply = (yes: boolean) => () => {
      this.close();
      this.desk.act({ t: 'answer', yes });
    };
    const modal = openModal({
      title: `${v.names[t.to]}: ${v.names[t.from]} offers a trade`,
      variant: 'ty-sheet small',
      dismissible: false,
      transient: true,
      body: h('div', { class: 'ty-two' }, side('You get', t.give, t.to), side('You give', t.get, t.from)),
      footer: [btn('No, thanks', reply(false)), btn('Accept', reply(true), 'primary')],
    });
    this.open = {
      modal,
      draw: () => {
        if (this.desk.view().phase !== 'trade') this.close();
      },
    };
  }
}
