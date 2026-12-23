/** The page furniture around a two-player square board: player cards, move sheet and action bar. */
import { h } from '../../ui/dom';
import './duel.css';

export interface CardInfo {
  name: string;
  /** e.g. "White · to move". */
  side: string;
  active: boolean;
  /** Material or piece lead, e.g. "+3". */
  lead?: string;
  clock?: string;
  low?: boolean;
}

export class DuelCard {
  readonly el: HTMLElement;
  /** Drawn by the game: the piece this player moves. */
  readonly mark = h('canvas', { class: 'duel-mark', attrs: { 'aria-hidden': 'true' } });
  /** Drawn by the game: what this player has captured. */
  readonly caps = h('canvas', { class: 'duel-caps' });
  private name = h('span', { class: 'duel-name' });
  private side = h('span', { class: 'duel-side' });
  private lead = h('span', { class: 'duel-lead' });
  private clock = h('span', { class: 'duel-clock', attrs: { hidden: '' } });

  constructor(place: 'top' | 'bottom') {
    this.el = h('div', { class: `duel-card ${place}` }, this.mark, h('div', { class: 'duel-who' }, this.name, this.side), this.caps, this.lead, this.clock);
  }

  set(i: CardInfo): void {
    this.name.textContent = i.name;
    this.side.textContent = i.side;
    this.lead.textContent = i.lead ?? '';
    this.clock.hidden = i.clock === undefined;
    this.clock.textContent = i.clock ?? '';
    this.clock.classList.toggle('low', !!i.low);
    this.el.classList.toggle('active', i.active);
  }
}

export class DuelFrame {
  readonly el: HTMLElement;
  readonly board = h('div', { class: 'duel-board' });
  readonly top = new DuelCard('top');
  readonly bottom = new DuelCard('bottom');
  readonly sheet = h('div', { class: 'duel-sheet', attrs: { 'aria-label': 'Moves', tabindex: '0' } });
  readonly bar = h('div', { class: 'duel-bar' });

  constructor(mount: HTMLElement) {
    this.el = h('div', { class: 'duel' }, this.top.el, this.board, this.sheet, this.bottom.el, this.bar);
    mount.append(this.el);
  }

  /** Keep the newest move visible in both layouts (sideways strip, tall sheet). */
  scrollSheet(): void {
    this.sheet.scrollLeft = this.sheet.scrollWidth;
    this.sheet.scrollTop = this.sheet.scrollHeight;
  }

  destroy(): void {
    this.el.remove();
  }
}

/** Size a small DOM canvas for crisp drawing and return its context (null while it has no size). */
export function fitCanvas(cv: HTMLCanvasElement): { g: CanvasRenderingContext2D; w: number; h: number; dpr: number } | null {
  const w = cv.clientWidth;
  const hgt = cv.clientHeight;
  const g = cv.getContext('2d');
  if (!g || !w || !hgt) return null;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(hgt * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h: hgt, dpr };
}
