import { describe, expect, it } from 'vitest';
import {
  cellCenter,
  cellRect,
  compilePath,
  diceRollFrame,
  fitSquareGrid,
  hitDie,
  hitGrid,
  PIECE_COLORS,
  resolveShade,
  sampleCubic,
  samplePath,
  seatColor,
} from '../src/board';

describe('board kit helpers', () => {
  it('fitSquareGrid fits largest square within margins and hitGrid maps points accurately', () => {
    const grid = fitSquareGrid(360, 600, 10, { top: 48, bottom: 84 }, 8);
    expect(grid.size).toBe(344);
    expect(grid.x).toBe(8);
    expect(grid.cell).toBeCloseTo(34.4);

    const r = cellRect(grid, 3, 7);
    const c = cellCenter(grid, 3, 7);
    expect(c.x).toBeCloseTo(r.x + r.w / 2);
    expect(c.y).toBeCloseTo(r.y + r.h / 2);
    expect(hitGrid(grid, c)).toEqual({ col: 3, row: 7 });
    expect(hitGrid(grid, { x: grid.x - 1, y: c.y })).toBeNull();
  });

  it('diceRollFrame animates deterministically and settles on finalValue', () => {
    const mid = diceRollFrame(5, 1000, 1250, 600);
    expect(mid.rolling).toBe(true);
    expect(mid.face).toBeGreaterThanOrEqual(1);
    expect(mid.face).toBeLessThanOrEqual(6);
    expect(diceRollFrame(5, 1000, 1250, 600)).toEqual(mid);

    const done = diceRollFrame(5, 1000, 1600, 600);
    expect(done).toEqual({ face: 5, tilt: 0, scale: 1, offsetY: 0, rolling: false });
    expect(hitDie(100, 200, 50, { x: 120, y: 210 })).toBe(true);
    expect(hitDie(100, 200, 50, { x: 140, y: 210 })).toBe(false);
  });

  it('compilePath and samplePath interpolate step-by-step with hop arc', () => {
    const path = compilePath(
      [
        { x: 0, y: 100 },
        { x: 50, y: 100 },
        { x: 100, y: 100 },
      ],
      100,
      1000,
      10,
    )!;
    expect(samplePath(path, 900)).toEqual({ x: 0, y: 100, step: 0, done: false });
    const midStep1 = samplePath(path, 1050);
    expect(midStep1.step).toBe(1);
    expect(midStep1.x).toBeCloseTo(25);
    expect(midStep1.y).toBeLessThan(100); // lifted by hop
    expect(samplePath(path, 1200)).toEqual({ x: 100, y: 100, step: 2, done: true });

    const curve = sampleCubic({ x: 0, y: 0 }, { x: 10, y: 20 }, { x: 30, y: 20 }, { x: 40, y: 0 }, 8);
    expect(curve).toHaveLength(9);
    expect(curve[0]).toEqual({ x: 0, y: 0 });
    expect(curve[8]).toEqual({ x: 40, y: 0 });
  });

  it('colors expose classic PIECE_COLORS and resolveShade handles hex strings', () => {
    expect(PIECE_COLORS.red.main).toMatch(/^#/);
    expect(PIECE_COLORS.green.light).toMatch(/^#/);
    expect(PIECE_COLORS.yellow.dark).toMatch(/^#/);
    expect(PIECE_COLORS.blue.main).toMatch(/^#/);
    const s = resolveShade(seatColor(1));
    expect(s.main).toBe(seatColor(1));
    expect(s.light).not.toBe(s.dark);
  });
});
