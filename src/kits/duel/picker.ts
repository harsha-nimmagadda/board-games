/**
 * Tap-tap and drag-and-drop on a grid of squares. The game says what may be picked up and where it may go;
 * the picker keeps the selection and the drag, and reports a finished move.
 */
import type { TableCanvas } from '../../board';

export interface PickerHost {
  pc: TableCanvas;
  /** Square under a canvas point, or null. */
  squareAt(p: { x: number; y: number }): number | null;
  /** May this square's piece be picked up now? */
  canPick(sq: number): boolean;
  canDrop(from: number, to: number): boolean;
  move(from: number, to: number, dragged: boolean): void;
  /** First look at every press (e.g. an open promotion picker). Return true to swallow it. */
  intercept?(p: { x: number; y: number }): boolean;
  /** A press on something that cannot be played. */
  refuse?(sq: number): void;
}

export class SquarePicker {
  selected: number | null = null;
  /** Square being dragged, once the finger has really moved. */
  dragging: number | null = null;
  point = { x: 0, y: 0 };
  private down: number | null = null;
  private wasSelected = false;
  private start = { x: 0, y: 0 };
  private abort = new AbortController();

  constructor(private host: PickerHost) {
    const c = host.pc.canvas;
    const o = { signal: this.abort.signal };
    c.addEventListener('pointerdown', (e) => this.onDown(e), o);
    c.addEventListener('pointermove', (e) => this.onMove(e), o);
    c.addEventListener('pointerup', (e) => this.onUp(e), o);
    c.addEventListener('pointercancel', () => this.cancelDrag(), o);
  }

  clear(): void {
    this.selected = null;
    this.cancelDrag();
  }

  private cancelDrag(): void {
    this.down = null;
    this.dragging = null;
    this.host.pc.redraw();
  }

  private onDown(e: PointerEvent): void {
    if (!e.isPrimary) return;
    const { host } = this;
    const p = host.pc.point(e);
    if (host.intercept?.(p)) return;
    const sq = host.squareAt(p);
    if (sq === null) return this.clear();
    const from = this.selected;
    if (from !== null && from !== sq && host.canDrop(from, sq)) {
      this.selected = null;
      host.move(from, sq, false);
      return;
    }
    if (!host.canPick(sq)) {
      host.refuse?.(sq);
      return this.clear();
    }
    this.wasSelected = from === sq;
    this.selected = sq;
    this.down = sq;
    this.start = p;
    this.point = p;
    try {
      host.pc.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic events have no capture */
    }
    host.pc.redraw();
  }

  private onMove(e: PointerEvent): void {
    if (this.down === null) return;
    this.point = this.host.pc.point(e);
    if (this.dragging === null && Math.hypot(this.point.x - this.start.x, this.point.y - this.start.y) > 7) this.dragging = this.down;
    if (this.dragging !== null) this.host.pc.redraw();
  }

  private onUp(e: PointerEvent): void {
    const from = this.down;
    if (from === null) return;
    const dragged = this.dragging !== null;
    this.cancelDrag();
    if (dragged) {
      const to = this.host.squareAt(this.host.pc.point(e));
      if (to !== null && to !== from && this.host.canDrop(from, to)) {
        this.selected = null;
        this.host.move(from, to, true);
      }
    } else if (this.wasSelected) {
      this.selected = null; // a second tap puts the piece down
    }
    this.host.pc.redraw();
  }

  destroy(): void {
    this.abort.abort();
  }
}
