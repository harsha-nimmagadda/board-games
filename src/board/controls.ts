/**
 * Table layout helper for board-game UIs: a canvas (`TableCanvas` with the theme's static background +
 * optional `staticDraw` board layer) filling the play area, plus an accessible DOM `ActionBar` under it.
 *
 *   const t = new BoardTable(ctx.mount, draw, { theme: PLAY, staticDraw });
 *   t.bar.set([{ label: 'Roll', primary: true, onClick: ... }]);
 */
import { TableCanvas, type DrawFn, type StaticFn } from './canvas';
import { WOOD, type Theme } from './theme';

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
  /** Label for the current value, e.g. v => `Bid ${v}`. */
  format: (v: number) => string;
  onChange?: (v: number) => void;
}

export class ActionBar {
  readonly el: HTMLDivElement;
  private row: HTMLDivElement;
  private sliderRow: HTMLDivElement;
  private slider: HTMLInputElement | null = null;
  private sig = '';

  constructor(parent: HTMLElement, theme?: Theme) {
    this.el = document.createElement('div');
    this.el.className = 'board-bar';
    if (theme?.barBg) this.el.style.background = theme.barBg;
    this.sliderRow = document.createElement('div');
    this.sliderRow.className = 'board-bar-slider';
    this.row = document.createElement('div');
    this.row.className = 'board-bar-row';
    this.el.append(this.sliderRow, this.row);
    parent.append(this.el);
  }

  /** Replace the buttons (no-op if nothing changed, so it is cheap to call on every update). */
  set(buttons: BarButton[], slider?: SliderSpec | null): void {
    const sig = JSON.stringify([
      buttons.map((b) => [b.label, b.primary, b.danger, b.disabled]),
      slider ? [slider.min, slider.max, slider.step] : null,
    ]);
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
      out.className = 'board-bar-value';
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

export interface BoardTableOpts {
  theme?: Theme;
  /** Game-specific static board layer painted on top of `theme.bg` in the same cached static pass. */
  staticDraw?: StaticFn;
  /** Alias for `staticDraw`. */
  drawStatic?: StaticFn;
  /** Alias for `staticDraw`. */
  background?: StaticFn;
}

export interface BoardTableConfig extends BoardTableOpts {
  draw: DrawFn;
}

export class BoardTable {
  readonly wrap: HTMLDivElement;
  readonly pc: TableCanvas;
  readonly bar: ActionBar;
  readonly theme: Theme;

  constructor(mount: HTMLElement, drawOrConfig: DrawFn | BoardTableConfig, opts: BoardTableOpts = {}) {
    const cfg: BoardTableOpts & { draw: DrawFn } =
      typeof drawOrConfig === 'function' ? { ...opts, draw: drawOrConfig } : drawOrConfig;
    this.theme = cfg.theme ?? WOOD;
    const boardStatic = cfg.staticDraw ?? cfg.drawStatic ?? cfg.background;
    const combinedStatic: StaticFn = (g, w, h) => {
      this.theme.bg(g, w, h);
      boardStatic?.(g, w, h);
    };

    this.wrap = document.createElement('div');
    this.wrap.className = 'board-wrap';
    mount.append(this.wrap);
    this.pc = new TableCanvas(this.wrap, cfg.draw, combinedStatic);
    this.bar = new ActionBar(this.wrap, this.theme);
  }

  destroy(): void {
    this.pc.destroy();
    this.wrap.remove();
  }
}
