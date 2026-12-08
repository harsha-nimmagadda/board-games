/**
 * Carrom UI:
 * - WOOD theme with a dark-framed polished maple Carrom board in the static layer.
 * - Board rotates so the current viewer's baseline sits at the bottom.
 * - Deterministic physics replay at real speed with knock / slide / capture sounds.
 * - Touch & mouse controls: drag along baseline (or use ActionBar slider), pull back from striker (slingshot) to aim & shoot.
 */
import {
  BoardTable,
  drawSeatPlate,
  drawText,
  pill,
  seatColor,
  WOOD,
  type SliderSpec,
} from '../../board';
import type { GameUI, Seat, UICtx } from '../types';
import {
  boardToCanvas,
  canvasToLocal,
  computeLayout,
  drawCarromBoardStatic,
  drawCarromPiece,
  drawCarromStriker,
  drawTrayInfo,
  localToCanvas,
  raycastAim,
  type CarromLayout,
} from './board';
import { countRemaining, seatTeam, type CarromAction, type CarromSettings, type CarromView } from './engine';
import {
  BASELINE_MAX,
  BASELINE_MIN,
  BASELINE_OFFSET,
  DT,
  MAX_STEPS,
  MAX_STRIKE_ANGLE,
  PIECE_R,
  STRIKER_R,
  createSim,
  findNearestFreeStrikerX,
  isStrikerPlacementFree,
  localToBoardDir,
  localToBoardPoint,
  seatToSide,
  stepSim,
  type Side,
  type SimState,
} from './physics';

interface ReplayState {
  sim: SimState;
  acc: number;
  lastNow: number;
  moving: boolean;
  lastKnockAt: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function createUI(ctx: UICtx<CarromAction, CarromSettings>): GameUI<CarromView> {
  let view: CarromView | null = null;
  let canAct = false;
  let lastMoves = -1;

  // Perspective management
  const singleLocalSeat = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null;
  let displaySide: Side = singleLocalSeat !== null ? seatToSide(singleLocalSeat, ctx.players.length) : 0;
  let pendingSide: Side = displaySide;

  // Aiming & striker placement state
  let strikerX = 0.5;
  let pointerMode: 'idle' | 'slide' | 'aim' = 'idle';
  let activePointerId = -1;
  let aimAngle = 0;
  let aimPower = 0;

  // Deterministic replay state
  let replay: ReplayState | null = null;
  let lastLayout: CarromLayout | null = null;

  const syncSliderUI = () => {
    const inp = table.bar.el.querySelector('input[type="range"]') as HTMLInputElement | null;
    const valEl = table.bar.el.querySelector('.board-bar-value') as HTMLElement | null;
    if (inp) inp.value = String(strikerX);
    if (valEl && view) {
      const ok = isStrikerPlacementFree(view.pieces, strikerX, displaySide);
      valEl.textContent = ok ? 'Striker position' : 'Blocked — slide';
      valEl.style.color = ok ? '#e8b64c' : '#fca5a5';
    }
  };

  const updateBar = () => {
    const v = view;
    if (!v || !canAct || v.over || replay !== null) {
      table.bar.set([], null);
      return;
    }
    const slider: SliderSpec = {
      min: BASELINE_MIN,
      max: BASELINE_MAX,
      step: 0.005,
      value: strikerX,
      format: (val) => (isStrikerPlacementFree(v.pieces, val, displaySide) ? 'Striker position' : 'Blocked — slide'),
      onChange: (val) => {
        strikerX = clamp(val, BASELINE_MIN, BASELINE_MAX);
        syncSliderUI();
        table.pc.redraw();
      },
    };
    table.bar.set(
      [
        {
          label: 'Centre',
          disabled: Math.abs(strikerX - 0.5) < 0.005,
          onClick: () => {
            strikerX = findNearestFreeStrikerX(v.pieces, displaySide, 0.5) ?? 0.5;
            syncSliderUI();
            table.pc.redraw();
          },
        },
      ],
      slider,
    );
    syncSliderUI();
  };

  const finishReplay = () => {
    replay = null;
    if (pendingSide !== displaySide) {
      displaySide = pendingSide;
    }
    if (view) {
      strikerX = findNearestFreeStrikerX(view.pieces, displaySide, 0.5) ?? 0.5;
    }
    updateBar();
    table.pc.redraw();
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const n = v.names.length;
    const lay = computeLayout(w, h, n);
    lastLayout = lay;

    // Advance replay simulation in real time
    if (replay && replay.moving) {
      const dtReal = Math.min(0.045, Math.max(0, (now - replay.lastNow) / 1000));
      replay.lastNow = now;
      replay.acc += dtReal;
      let anyHit = false;
      let anyPocket = false;
      let subSteps = 0;
      while (replay.acc >= DT && replay.moving && subSteps < 16) {
        replay.acc -= DT;
        subSteps++;
        const ev = stepSim(replay.sim);
        if (ev.pieceHits > 0 || ev.wallHits > 0) anyHit = true;
        if (ev.pocketed.length > 0) anyPocket = true;
        if (!ev.moving || replay.sim.steps >= MAX_STEPS) {
          replay.moving = false;
          break;
        }
      }
      if (anyPocket) ctx.sound('capture');
      if (anyHit && now - replay.lastKnockAt >= 45) {
        replay.lastKnockAt = now;
        ctx.sound('knock');
      }
      if (!replay.moving) {
        finishReplay();
      } else {
        table.pc.animate(60);
      }
    }

    const piecePxR = PIECE_R * lay.boardSize;
    const strikerPxR = STRIKER_R * lay.boardSize;

    // 1. Draw subtle baseline highlight when it's local player's turn to shoot
    if (canAct && !v.over && !replay) {
      const p1 = localToCanvas(BASELINE_MIN, 1 - BASELINE_OFFSET, lay);
      const p2 = localToCanvas(BASELINE_MAX, 1 - BASELINE_OFFSET, lay);
      g.save();
      g.strokeStyle = 'rgba(232, 182, 76, 0.36)';
      g.lineWidth = strikerPxR * 1.45;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(p1.x, p1.y);
      g.lineTo(p2.x, p2.y);
      g.stroke();
      g.restore();
    }

    // 2. Draw pieces (either from active replay simulation or settled view state)
    if (replay) {
      for (const b of replay.sim.bodies) {
        if (b.pocketed) continue;
        const pt = boardToCanvas(b.x, b.y, lay, displaySide);
        if (b.kind === 'striker') {
          drawCarromStriker(g, pt.x, pt.y, strikerPxR);
        } else {
          drawCarromPiece(g, pt.x, pt.y, piecePxR, b.kind);
        }
      }
    } else {
      for (const p of v.pieces) {
        if (p.pocketed) continue;
        const pt = boardToCanvas(p.x, p.y, lay, displaySide);
        drawCarromPiece(g, pt.x, pt.y, piecePxR, p.kind);
      }
    }

    // 3. Draw interactive striker, aim guide, and slingshot pullback
    if (canAct && !v.over && !replay) {
      const free = isStrikerPlacementFree(v.pieces, strikerX, displaySide);
      const sPt = localToCanvas(strikerX, 1 - BASELINE_OFFSET, lay);

      // Draw aim guide if pulling back
      if (pointerMode === 'aim' && aimPower > 0.02 && free) {
        const dirLocal = { x: Math.sin(aimAngle), y: -Math.cos(aimAngle) };
        const guideMode = v.settings.aimGuide;

        if (guideMode !== 'off') {
          const originBoard = localToBoardPoint(strikerX, 1 - BASELINE_OFFSET, displaySide);
          const dirBoard = localToBoardDir(dirLocal.x, dirLocal.y, displaySide);
          const maxRay = guideMode === 'long' ? 0.65 : 0.22;
          const cast = raycastAim(v.pieces, originBoard, dirBoard, maxRay);
          const endLocal = {
            x: strikerX + dirLocal.x * cast.dist,
            y: 1 - BASELINE_OFFSET + dirLocal.y * cast.dist,
          };
          const endCanvas = localToCanvas(endLocal.x, endLocal.y, lay);

          g.save();
          g.setLineDash([6, 5]);
          g.lineWidth = Math.max(1.8, lay.boardSize * 0.005);
          g.strokeStyle = 'rgba(255, 250, 230, 0.86)';
          g.beginPath();
          g.moveTo(sPt.x, sPt.y);
          g.lineTo(endCanvas.x, endCanvas.y);
          g.stroke();

          if (guideMode === 'long') {
            g.setLineDash([]);
            g.beginPath();
            g.arc(endCanvas.x, endCanvas.y, strikerPxR, 0, Math.PI * 2);
            g.strokeStyle = 'rgba(255, 250, 230, 0.6)';
            g.lineWidth = 1.5;
            g.stroke();

            if (cast.hitPiece) {
              // Show predicted target piece travel direction
              const hitPos = localToBoardPoint(endLocal.x, endLocal.y, displaySide);
              const tx = cast.hitPiece.x - hitPos.x;
              const ty = cast.hitPiece.y - hitPos.y;
              const tl = Math.hypot(tx, ty) || 1;
              const targetCanvas = boardToCanvas(cast.hitPiece.x, cast.hitPiece.y, lay, displaySide);
              const targetEnd = boardToCanvas(
                cast.hitPiece.x + (tx / tl) * 0.14,
                cast.hitPiece.y + (ty / tl) * 0.14,
                lay,
                displaySide,
              );
              g.setLineDash([4, 4]);
              g.strokeStyle = 'rgba(251, 191, 36, 0.85)';
              g.lineWidth = 1.8;
              g.beginPath();
              g.moveTo(targetCanvas.x, targetCanvas.y);
              g.lineTo(targetEnd.x, targetEnd.y);
              g.stroke();
            }
          }
          g.restore();
        }

        // Slingshot pullback band & power ring
        const pullPx = (0.03 + aimPower * 0.18) * lay.boardSize;
        const handleX = sPt.x - dirLocal.x * pullPx;
        const handleY = sPt.y - dirLocal.y * pullPx;
        const powerColor = aimPower < 0.4 ? '#fbbf24' : aimPower < 0.75 ? '#f97316' : '#ef4444';

        g.save();
        g.strokeStyle = powerColor;
        g.lineWidth = Math.max(2.4, strikerPxR * 0.25);
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(sPt.x, sPt.y);
        g.lineTo(handleX, handleY);
        g.stroke();

        // Tension ring around striker
        g.beginPath();
        g.arc(sPt.x, sPt.y, strikerPxR * (1.28 + aimPower * 0.45), 0, Math.PI * 2);
        g.strokeStyle = powerColor;
        g.lineWidth = Math.max(2, strikerPxR * 0.18);
        g.stroke();

        // Pullback knob
        g.beginPath();
        g.arc(handleX, handleY, Math.max(5, strikerPxR * 0.42), 0, Math.PI * 2);
        g.fillStyle = powerColor;
        g.fill();

        const pct = `${Math.round(aimPower * 100)}%`;
        pill(g, pct, handleX, handleY + Math.max(18, strikerPxR * 1.15), {
          size: 11.5,
          bg: 'rgba(20, 11, 6, 0.88)',
          fg: powerColor,
          border: powerColor,
        });
        g.restore();
      } else if (pointerMode === 'idle') {
        // Subtle drag prompt when idle on first move or blocked
        if (!free) {
          pill(g, 'Blocked — slide striker', sPt.x, sPt.y - strikerPxR - 16, {
            size: 11,
            bg: 'rgba(127, 29, 29, 0.9)',
            fg: '#fecaca',
            border: '#ef4444',
          });
        } else if (v.moves === 0) {
          drawText(g, 'Drag striker to aim & shoot', sPt.x, sPt.y - strikerPxR - 14, {
            size: 11.5,
            color: '#fffbeb',
            outline: 'rgba(24, 13, 7, 0.75)',
          });
        }
      }

      drawCarromStriker(g, sPt.x, sPt.y, strikerPxR, { active: true, blocked: !free });
    }

    // 4. Draw player seat plates
    const remWhite = replay
      ? replay.sim.bodies.filter((b) => !b.pocketed && b.kind === 'white').length
      : countRemaining(v.pieces, 'white');
    const remBlack = replay
      ? replay.sim.bodies.filter((b) => !b.pocketed && b.kind === 'black').length
      : countRemaining(v.pieces, 'black');
    for (let s = 0; s < n; s++) {
      const team = seatTeam(s);
      const colorName = team === 0 ? 'White' : 'Black';
      const rem = team === 0 ? remWhite : remBlack;
      const sub =
        v.settings.match === 'one'
          ? `${colorName} · ${rem} left`
          : `${colorName} · ${v.teamScores[team]} pts`;
      const sp = lay.plates[s]!;
      drawSeatPlate(
        g,
        {
          name: v.names[s] ?? `P${s + 1}`,
          color: seatColor(s),
          sub,
          active: !v.over && v.turn === s,
          bot: ctx.players[s]?.kind === 'bot',
        },
        sp.x,
        sp.y,
        lay.plateScale,
        WOOD,
      );
    }

    // 5. Draw remaining-pieces / Queen status tray
    const trayY = lay.landscape ? lay.panelTopY + 20 : Math.min(h - 14, lay.frameY + lay.frameSize + 15);
    drawTrayInfo(
      g,
      lay.panelX,
      trayY,
      remWhite,
      remBlack,
      v.queenState,
      v.queenHolder,
      v.board,
      v.settings.match,
    );
  };

  const table = new BoardTable(ctx.mount, draw, {
    theme: WOOD,
    staticDraw: (g, w, h) => drawCarromBoardStatic(g, computeLayout(w, h, ctx.players.length)),
  });

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view || view.over || replay !== null || !lastLayout) return;
    const p = table.pc.point(e);
    const lay = lastLayout;
    const loc = canvasToLocal(p.x, p.y, lay);
    const sPt = localToCanvas(strikerX, 1 - BASELINE_OFFSET, lay);
    const strikerPxR = STRIKER_R * lay.boardSize;
    const hitR = Math.max(24, strikerPxR * 2.1);

    if (Math.hypot(p.x - sPt.x, p.y - sPt.y) <= hitR) {
      pointerMode = 'aim';
      activePointerId = e.pointerId;
      aimAngle = 0;
      aimPower = 0;
      table.pc.canvas.setPointerCapture?.(e.pointerId);
      table.pc.redraw();
      return;
    }

    // Tap or drag anywhere along the baseline rail to slide the striker
    const nearBaselineY = Math.abs(loc.y - (1 - BASELINE_OFFSET)) <= 0.085;
    const nearBaselineX = loc.x >= BASELINE_MIN - 0.06 && loc.x <= BASELINE_MAX + 0.06;
    if (nearBaselineY && nearBaselineX) {
      pointerMode = 'slide';
      activePointerId = e.pointerId;
      strikerX = clamp(loc.x, BASELINE_MIN, BASELINE_MAX);
      syncSliderUI();
      table.pc.canvas.setPointerCapture?.(e.pointerId);
      table.pc.redraw();
    }
  };

  const onMove = (e: PointerEvent) => {
    if (pointerMode === 'idle' || e.pointerId !== activePointerId || !lastLayout || !view) return;
    const p = table.pc.point(e);
    const loc = canvasToLocal(p.x, p.y, lastLayout);

    if (pointerMode === 'slide') {
      strikerX = clamp(loc.x, BASELINE_MIN, BASELINE_MAX);
      syncSliderUI();
      table.pc.redraw();
      return;
    }

    if (pointerMode === 'aim') {
      const dx = strikerX - loc.x;
      const dy = 1 - BASELINE_OFFSET - loc.y;
      const pullDist = Math.hypot(dx, dy);
      const rawAngle = Math.atan2(dx, -dy);
      const deadzone = 0.03;
      const maxPull = 0.21;

      if (pullDist <= deadzone || Math.abs(rawAngle) > MAX_STRIKE_ANGLE + 0.35) {
        aimPower = 0;
      } else {
        aimAngle = clamp(rawAngle, -MAX_STRIKE_ANGLE, MAX_STRIKE_ANGLE);
        aimPower = clamp((pullDist - deadzone) / (maxPull - deadzone), 0, 1);
      }
      table.pc.redraw();
    }
  };

  const onUp = (e: PointerEvent) => {
    if (pointerMode === 'idle' || e.pointerId !== activePointerId) return;
    const wasAim = pointerMode === 'aim';
    const power = aimPower;
    const angle = aimAngle;
    pointerMode = 'idle';
    activePointerId = -1;
    aimPower = 0;
    table.pc.canvas.releasePointerCapture?.(e.pointerId);

    if (wasAim && power >= 0.04 && canAct && view && !view.over) {
      if (isStrikerPlacementFree(view.pieces, strikerX, displaySide)) {
        ctx.act({ t: 'strike', x: strikerX, angle, power });
      } else {
        ctx.sound('error');
      }
    }
    table.pc.redraw();
  };

  table.pc.canvas.addEventListener('pointerdown', onDown);
  table.pc.canvas.addEventListener('pointermove', onMove);
  table.pc.canvas.addEventListener('pointerup', onUp);
  table.pc.canvas.addEventListener('pointercancel', onUp);

  return {
    update(v: CarromView, viewer: Seat | null, act: boolean) {
      const n = v.names.length;
      const desiredSide: Side =
        singleLocalSeat !== null
          ? seatToSide(singleLocalSeat, n)
          : viewer !== null
            ? seatToSide(viewer, n)
            : displaySide;
      pendingSide = desiredSide;

      if (lastMoves >= 0 && v.moves > lastMoves && v.lastShot) {
        const ls = v.lastShot;
        // In pass-and-play, keep the shooter's side facing bottom while their shot replays
        if (singleLocalSeat === null) displaySide = ls.side;
        replay = {
          sim: createSim(ls.beforePieces, ls.strike, ls.side),
          acc: 0,
          lastNow: performance.now(),
          moving: true,
          lastKnockAt: 0,
        };
        ctx.sound('slide');
        table.pc.animate(60);
      } else if (lastMoves < 0 || v.moves < lastMoves || !v.lastShot) {
        replay = null;
        displaySide = desiredSide;
      } else if (!replay) {
        displaySide = desiredSide;
      }

      view = v;
      canAct = act;
      lastMoves = v.moves;

      if (!replay && canAct) {
        strikerX = findNearestFreeStrikerX(v.pieces, displaySide, 0.5) ?? 0.5;
      }
      pointerMode = 'idle';
      aimPower = 0;

      updateBar();
      table.pc.redraw();
    },

    destroy() {
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.pc.canvas.removeEventListener('pointermove', onMove);
      table.pc.canvas.removeEventListener('pointerup', onUp);
      table.pc.canvas.removeEventListener('pointercancel', onUp);
      table.destroy();
    },
  };
}
