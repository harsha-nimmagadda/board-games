/**
 * Table themes for BoardTable: each paints a static background into TableCanvas's cached static layer
 * and supplies matching ink, accent, font, and seat-plate colours.
 */
import { UI_FONT } from './render';

export interface Theme {
  name: string;
  /** Static table background (called only on resize or invalidateStatic). */
  bg: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  ink: string;
  dimInk: string;
  accent: string;
  plateBg: string;
  plateBorder: string;
  plateInk: string;
  plateSub: string;
  font: string;
  /** Optional CSS background for the bottom ActionBar (defaults to matching the theme). */
  barBg?: string;
}

/** Warm wooden tabletop with subtle procedural grain baked into the static layer. */
export const WOOD: Theme = {
  name: 'wood',
  ink: '#f6ebd8',
  dimInk: '#cbb89d',
  accent: '#e8b64c',
  plateBg: 'rgba(28, 15, 8, 0.88)',
  plateBorder: 'rgba(232, 182, 76, 0.48)',
  plateInk: '#f6ebd8',
  plateSub: '#e8b64c',
  font: UI_FONT,
  barBg: 'linear-gradient(rgba(28,15,8,0), rgba(24,13,7,0.88) 32%)',
  bg(ctx, w, h) {
    const g = ctx.createRadialGradient(w * 0.5, h * 0.42, Math.min(w, h) * 0.08, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    g.addColorStop(0, '#5a361f');
    g.addColorStop(0.55, '#3f2414');
    g.addColorStop(1, '#24130a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Subtle procedural wood planks & grain lines (runs once per resize).
    ctx.save();
    const plankH = Math.max(64, Math.round(h / 7));
    for (let y = 0; y < h; y += plankH) {
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(0, y, w, 1);
      ctx.fillStyle = 'rgba(255,220,175,0.035)';
      ctx.fillRect(0, y + 1, w, 1);
    }
    ctx.lineWidth = 1;
    for (let i = 0; i < 42; i++) {
      const y0 = ((i * 73 + 19) % 1000) / 1000 * h;
      const amp = 3 + (i % 5) * 2.2;
      const freq = 0.008 + (i % 4) * 0.004;
      const phase = i * 1.7;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(20, 9, 3, 0.16)' : 'rgba(255, 210, 155, 0.045)';
      ctx.beginPath();
      for (let x = 0; x <= w; x += 24) {
        const yy = y0 + Math.sin(x * freq + phase) * amp;
        if (x === 0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    ctx.restore();
  },
};

/** Light cream paper tabletop (pen-and-paper / strategy feel). */
export const PAPER: Theme = {
  name: 'paper',
  ink: '#1f2937',
  dimInk: '#57606a',
  accent: '#b45309',
  plateBg: 'rgba(255, 252, 244, 0.94)',
  plateBorder: 'rgba(120, 92, 52, 0.35)',
  plateInk: '#1f2937',
  plateSub: '#b45309',
  font: UI_FONT,
  barBg: 'linear-gradient(rgba(236,226,204,0), rgba(226,214,188,0.92) 32%)',
  bg(ctx, w, h) {
    const g = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.1, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    g.addColorStop(0, '#fbf6ea');
    g.addColorStop(0.65, '#f2ead6');
    g.addColorStop(1, '#e3d7bd');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Faint paper grain speckles.
    ctx.save();
    ctx.fillStyle = 'rgba(110, 88, 52, 0.04)';
    for (let i = 0; i < 120; i++) {
      const px = ((i * 197 + 31) % 997) / 997 * w;
      const py = ((i * 313 + 73) % 991) / 991 * h;
      ctx.fillRect(px, py, 1.5, 1.5);
    }
    ctx.restore();
  },
};

/** Bright, cheerful tabletop for Ludo, Snakes & Ladders, and family board games. */
export const PLAY: Theme = {
  name: 'play',
  ink: '#1e293b',
  dimInk: '#475569',
  accent: '#f59e0b',
  plateBg: 'rgba(255, 255, 255, 0.94)',
  plateBorder: 'rgba(30, 41, 59, 0.18)',
  plateInk: '#0f172a',
  plateSub: '#0284c7',
  font: UI_FONT,
  barBg: 'linear-gradient(rgba(209,233,252,0), rgba(190,222,248,0.94) 32%)',
  bg(ctx, w, h) {
    const g = ctx.createRadialGradient(w * 0.5, h * 0.42, Math.min(w, h) * 0.1, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
    g.addColorStop(0, '#f4faff');
    g.addColorStop(0.55, '#dff0fe');
    g.addColorStop(1, '#c3e0fa');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Cheerful soft polka dots.
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    const step = 44;
    for (let row = 0, y = step * 0.5; y < h; row++, y += step) {
      const offset = (row % 2) * (step * 0.5);
      for (let x = offset; x < w; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  },
};
