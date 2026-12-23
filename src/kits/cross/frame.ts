/** The page around a four-armed race board: seat cards, and a tray with the throw, the news and the choices. */
import { h } from '../../ui/dom';
import './cross.css';

export type Corner = 'tl' | 'tr' | 'bl' | 'br';

export interface SeatInfo {
  name: string;
  side: string;
  active: boolean;
  home: number;
  total: number;
  /** e.g. "1st" once finished. */
  rank?: string;
}

export class SeatCard {
  readonly el: HTMLElement;
  /** Drawn by the game: this seat's piece. */
  readonly mark = h('canvas', { class: 'cross-mark', attrs: { 'aria-hidden': 'true' } });
  private name = h('span', { class: 'cross-name' });
  private side = h('span', { class: 'cross-side' });
  private pips = h('span', { class: 'cross-pips', attrs: { role: 'img' } });
  private rank = h('span', { class: 'cross-rank' });

  constructor(corner: Corner) {
    this.el = h('div', { class: 'cross-card' }, this.mark, h('div', { class: 'cross-who' }, this.name, this.side), this.pips, this.rank);
    this.el.dataset.corner = corner;
  }

  set(i: SeatInfo): void {
    this.name.textContent = i.name;
    this.side.textContent = i.side;
    this.el.classList.toggle('active', i.active);
    this.el.classList.toggle('done', !!i.rank);
    this.rank.textContent = i.rank ?? '';
    this.pips.hidden = !!i.rank;
    this.pips.setAttribute('aria-label', `${i.home} of ${i.total} home`);
    this.pips.replaceChildren(...Array.from({ length: i.total }, (_, k) => h('span', { class: k < i.home ? 'cross-pip on' : 'cross-pip' })));
  }
}

export interface Choice {
  text: string;
  onClick: () => void;
}

/** One of several throws waiting to be used. */
export interface Chip {
  text: string;
  on: boolean;
  disabled: boolean;
  onClick: () => void;
}

export class CrossFrame {
  readonly el: HTMLElement;
  readonly board = h('div', { class: 'cross-board' });
  readonly cards: SeatCard[];
  /** The thing you throw: a real button around a canvas the game draws. */
  readonly face = h('canvas');
  readonly throwBtn = h('button', { class: 'cross-throw', attrs: { type: 'button' } }, this.face);
  private say = h('p', { class: 'cross-say', attrs: { 'aria-live': 'polite' } });
  private chips = h('div', { class: 'cross-bank' });
  private choices = h('div', { class: 'cross-choices' });

  constructor(mount: HTMLElement, corners: readonly Corner[], onThrow: () => void) {
    this.cards = corners.map((c) => new SeatCard(c));
    this.throwBtn.addEventListener('click', onThrow);
    this.el = h('div', { class: 'cross' }, ...this.cards.map((c) => c.el), this.board, h('div', { class: 'cross-tray' }, this.throwBtn, h('div', { class: 'cross-talk' }, h('div', { class: 'cross-line' }, this.say, this.chips), this.choices)));
    mount.append(this.el);
  }

  tell(text: string): void {
    if (this.say.textContent !== text) this.say.textContent = text;
  }

  /** Throws in hand, for games where one turn can hold several. */
  bank(list: readonly Chip[]): void {
    this.chips.replaceChildren(
      ...list.map((c) => {
        const b = h('button', { class: c.on ? 'cross-chip on' : 'cross-chip', text: c.text, attrs: { type: 'button', 'aria-pressed': String(c.on), 'aria-label': `Use ${c.text}` }, on: { click: c.onClick } });
        b.disabled = c.disabled;
        return b;
      }),
    );
  }

  offer(list: readonly Choice[]): void {
    this.choices.replaceChildren(...list.map((c) => h('button', { class: 'btn small', text: c.text, attrs: { type: 'button' }, on: { click: c.onClick } })));
  }

  destroy(): void {
    this.el.remove();
  }
}
