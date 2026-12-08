/**
 * Table layout helper for card-game UIs: a canvas (TableCanvas with the felt static layer) filling the play area,
 * plus a DOM action bar under it for buttons (Fold / Call / Raise, Draw, Show, Sort...).
 * Buttons are real <button>s so they are accessible and big enough on phones.
 *
 *   const t = new CardTable(ctx.mount, draw);
 *   t.bar.set([{ label: 'Fold', onClick: ... }, { label: 'Call 20', primary: true, onClick: ... }]);
 *   t.bar.set([]);  // hides the bar contents (keeps its height stable)
 */
import { TableCanvas, type DrawFn } from './canvas';
import { drawFelt } from './render';

export interface BarButton {
  label: string;
  onClick: () => void;
  primary?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** Keyboard shortcut shown in the title (handled by the game). */
  hint?: string;
}

export interface SliderSpec {
  min: number;
  max: number;
  step: number;
  value: number;
  /** Label for the current value, e.g. v => `Raise to ${v}`. */
  format: (v: number) => string;
  onChange?: (v: number) => void;
}

export class ActionBar {
  readonly el: HTMLDivElement;
  private row: HTMLDivElement;
  private sliderRow: HTMLDivElement;
  private slider: HTMLInputElement | null = null;
  private sig = '';

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'card-bar';
    this.sliderRow = document.createElement('div');
    this.sliderRow.className = 'card-bar-slider';
    this.row = document.createElement('div');
    this.row.className = 'card-bar-row';
    this.el.append(this.sliderRow, this.row);
    parent.append(this.el);
  }

  /** Replace the buttons (no-op if nothing changed, so it is cheap to call on every update). */
  set(buttons: BarButton[], slider?: SliderSpec | null): void {
    const sig = JSON.stringify([buttons.map((b) => [b.label, b.primary, b.danger, b.disabled]), slider ? [slider.min, slider.max, slider.step] : null]);
    // Handlers close over fresh state, so always rebind them; only rebuild the DOM when the look changed.
    if (sig === this.sig) {
      const els = this.row.querySelectorAll('button');
      buttons.forEach((b, i) => {
        const el = els[i];
        if (el) el.onclick = () => b.onClick();
      });
      if (slider && this.slider) this.slider.oninput = () => slider.onChange?.(Number(this.slider!.value));
      return;
    }
    this.sig = sig;
    this.row.replaceChildren(
      ...buttons.map((b) => {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `btn small${b.primary ? ' primary' : ''}${b.danger ? ' danger' : ''}`;
        el.textContent = b.label;
        el.disabled = !!b.disabled;
        if (b.hint) el.title = b.hint;
        el.onclick = () => b.onClick();
        return el;
      }),
    );
    this.sliderRow.replaceChildren();
    this.slider = null;
    if (slider) {
      const out = document.createElement('span');
      out.className = 'card-bar-value';
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = String(slider.min);
      inp.max = String(slider.max);
      inp.step = String(slider.step);
      inp.value = String(slider.value);
      const show = () => (out.textContent = slider.format(Number(inp.value)));
      inp.oninput = () => {
        show();
        slider.onChange?.(Number(inp.value));
      };
      show();
      this.slider = inp;
      this.sliderRow.append(inp, out);
    }
    this.el.classList.toggle('has-slider', !!slider);
  }

  get sliderValue(): number | null {
    return this.slider ? Number(this.slider.value) : null;
  }
}

export class CardTable {
  readonly wrap: HTMLDivElement;
  readonly pc: TableCanvas;
  readonly bar: ActionBar;

  constructor(mount: HTMLElement, draw: DrawFn, o: { drawStatic?: (g: CanvasRenderingContext2D, w: number, h: number) => void } = {}) {
    ensureStyle();
    this.wrap = document.createElement('div');
    this.wrap.className = 'card-wrap';
    mount.append(this.wrap);
    this.pc = new TableCanvas(this.wrap, draw, o.drawStatic ?? drawFelt);
    this.bar = new ActionBar(this.wrap);
  }

  destroy(): void {
    this.pc.destroy();
    this.wrap.remove();
  }
}

let styled = false;
function ensureStyle(): void {
  if (styled || typeof document === 'undefined') return;
  styled = true;
  const s = document.createElement('style');
  s.textContent = `
.card-wrap { flex: 1; min-height: 0; display: flex; flex-direction: column; width: 100%; }
.card-wrap > .table-box { flex: 1 1 0; height: auto; min-height: 0; }
.card-bar { flex: none; display: flex; flex-direction: column; gap: 6px; padding: 8px 10px calc(8px + env(safe-area-inset-bottom));
  background: linear-gradient(rgba(4,24,15,.0), rgba(4,24,15,.85) 30%); min-height: 54px; }
.card-bar-row { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
.card-bar-row .btn { min-width: 84px; }
.card-bar-slider { display: none; align-items: center; gap: 10px; justify-content: center; }
.card-bar.has-slider .card-bar-slider { display: flex; }
.card-bar-slider input[type=range] { flex: 1; max-width: 320px; accent-color: #e8b64c; }
.card-bar-value { min-width: 110px; font-weight: 700; color: #e8b64c; }
`;
  document.head.append(s);
}
