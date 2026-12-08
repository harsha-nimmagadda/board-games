/**
 * A crisp, auto-resizing canvas that fills its parent. Draw in CSS pixels; devicePixelRatio is handled.
 *
 *   const pc = new TableCanvas(mount, (ctx, w, h) => draw(ctx, w, h));
 *   pc.canvas.addEventListener('pointerdown', (e) => { const p = pc.point(e); ... });
 *   pc.redraw();          // after a state change
 *   pc.animate(400);      // redraw every frame for 400 ms (pen-stroke animations)
 *
 * Performance (from Coil 6bda386): DPR is capped at 2; the size comes from the ResizeObserver (no layout reads
 * per frame); anything that rarely changes (grid paper, track outlines, board lines) belongs in the optional
 * static layer, which is baked into an offscreen canvas and only redrawn on resize or invalidateStatic().
 * Add `?debug` to the URL for an fps / draw-time overlay.
 */
import { PerfMeter } from './perf';

export type DrawFn = (ctx: CanvasRenderingContext2D, w: number, h: number, now: number) => void;
export type StaticFn = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

export const MAX_DPR = 2;

export class TableCanvas {
  readonly canvas: HTMLCanvasElement;
  /** Box that takes the free space in the parent; the canvas is absolutely positioned inside it. */
  readonly box: HTMLDivElement;
  readonly ctx: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  private ro: ResizeObserver | null = null;
  private raf = 0;
  private animUntil = 0;
  private destroyed = false;
  private dpr = 1;
  private staticCanvas: HTMLCanvasElement | null = null;
  private staticDirty = true;
  private perf: PerfMeter;

  /** `drawStatic`: optional background layer, cached until resize or invalidateStatic(). */
  constructor(
    parent: HTMLElement,
    private draw: DrawFn,
    private drawStatic?: StaticFn,
  ) {
    this.box = document.createElement('div');
    this.box.className = 'table-box';
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'table-canvas';
    this.canvas.style.touchAction = 'none';
    this.box.append(this.canvas);
    parent.append(this.box);
    this.ctx = this.canvas.getContext('2d')!;
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver((entries) => {
        const r = entries[entries.length - 1]?.contentRect;
        if (r) this.resize(r.width, r.height);
      });
      this.ro.observe(this.box);
    }
    this.perf = new PerfMeter(document.body);
    const r = this.box.getBoundingClientRect();
    this.resize(r.width, r.height, false);
    // Not painted synchronously: a draw callback may refer to `pc` (const) which is not assigned until we return.
    this.redraw();
  }

  private resize(cssW: number, cssH: number, paint = true): void {
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    this.dpr = dpr;
    this.w = Math.max(1, cssW);
    this.h = Math.max(1, cssH);
    this.staticDirty = true;
    const pw = Math.round(this.w * dpr);
    const ph = Math.round(this.h * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (paint) this.paint(performance.now());
  }

  /** Pointer/mouse event -> canvas CSS-pixel coordinates. */
  point(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  /** Redraw the static layer on the next frame (e.g. after the track or board size changed). */
  invalidateStatic(): void {
    this.staticDirty = true;
    this.redraw();
  }

  private paintStatic(): void {
    if (!this.drawStatic) return;
    if (this.staticDirty || !this.staticCanvas) {
      const c = this.staticCanvas ?? document.createElement('canvas');
      c.width = this.canvas.width;
      c.height = this.canvas.height;
      const g = c.getContext('2d')!;
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      g.clearRect(0, 0, this.w, this.h);
      this.drawStatic(g, this.w, this.h);
      this.staticCanvas = c;
      this.staticDirty = false;
    }
    this.ctx.drawImage(this.staticCanvas, 0, 0, this.w, this.h);
  }

  private paint(now: number): void {
    if (this.destroyed) return;
    const t0 = performance.now();
    this.ctx.clearRect(0, 0, this.w, this.h);
    this.paintStatic();
    this.draw(this.ctx, this.w, this.h, now);
    this.perf.frame(now, performance.now() - t0);
  }

  redraw(): void {
    if (this.raf) return; // a frame is already queued
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /** Keep redrawing every frame for `ms` (from now). */
  animate(ms: number): void {
    this.animUntil = Math.max(this.animUntil, performance.now() + ms);
    this.redraw();
  }

  private frame(t: number): void {
    this.raf = 0;
    this.paint(t);
    if (t < this.animUntil) this.redraw();
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    this.perf.dispose();
    this.staticCanvas = null;
    this.box.remove();
  }
}

/** 0..1 eased progress of an animation that started at `start` and lasts `dur` ms. */
export function progress(now: number, start: number, dur: number): number {
  if (dur <= 0) return 1;
  const t = Math.min(1, Math.max(0, (now - start) / dur));
  return 1 - (1 - t) * (1 - t);
}
