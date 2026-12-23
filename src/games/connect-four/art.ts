/** The booth's cabinet and tokens. Stars are coral with a cream star, moons are cream with a plum crescent: shape tells them apart, not only colour. */
export const PLUM = '#3a1f4d';
export const HOLE = '#22112f';
export const TEAL = '#0f766e';
export const DEEP = '#0a4f4a';
export const CORAL = '#ff6f59';
export const CREAM = '#fff1cf';
export const BULB = '#ffd166';

export interface Cabinet {
  x: number;
  /** Top of the first row of holes. */
  y: number;
  cell: number;
  cols: number;
  rows: number;
  /** Width of the frame round the holes. */
  pad: number;
}

/** Fits the holes, one row of space above for the waiting token, and the foot. */
export function fitCabinet(w: number, h: number, cols: number, rows: number, edge = 6): Cabinet {
  const cell = Math.max(12, Math.min((w - edge * 2) / (cols + 0.5), (h - 4) / (rows + 1.75)));
  const pad = cell * 0.2;
  const tall = cell * (rows + 1.7);
  return { x: (w - cell * cols) / 2, y: (h - tall) / 2 + cell * 1.22, cell, cols, rows, pad };
}

export const centre = (k: Cabinet, col: number, row: number) => ({ x: k.x + (col + 0.5) * k.cell, y: k.y + (row + 0.5) * k.cell });

export function drawToken(g: CanvasRenderingContext2D, x: number, y: number, r: number, side: number, spin = 0): void {
  g.save();
  g.translate(x, y);
  g.rotate(spin);
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fillStyle = side ? '#d9bd84' : '#b93a2c';
  g.fill();
  g.beginPath();
  g.arc(0, 0, r * 0.86, 0, Math.PI * 2);
  g.fillStyle = side ? CREAM : CORAL;
  g.fill();
  g.beginPath();
  if (side) {
    // A crescent: the outer arc, then a tighter one back
    g.arc(0, 0, r * 0.56, -Math.PI * 0.3, Math.PI * 0.8, false);
    g.quadraticCurveTo(r * 0.32, r * 0.3, r * 0.33, -r * 0.453);
    g.fillStyle = PLUM;
  } else {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const d = r * (i % 2 ? 0.28 : 0.64);
      g.lineTo(Math.cos(a) * d, Math.sin(a) * d);
    }
    g.fillStyle = CREAM;
  }
  g.closePath();
  g.fill();
  g.restore();
}

/** Everything behind the tokens: the foot and the dark inside. */
export function paintBack(g: CanvasRenderingContext2D, k: Cabinet): void {
  const { x, y, cell, pad } = k;
  const w = cell * k.cols;
  const h = cell * k.rows;
  g.fillStyle = 'rgba(20, 8, 30, .35)';
  g.beginPath();
  g.ellipse(x + w / 2, y + h + cell * 0.46, w * 0.56, cell * 0.1, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = DEEP;
  g.beginPath();
  g.roundRect(x - pad * 1.2, y + h + pad * 0.4, w + pad * 2.4, cell * 0.36, cell * 0.08);
  g.fill();
  g.fillStyle = HOLE;
  g.fillRect(x, y, w, h);
}

/** The teal front, with the holes cut out so tokens drop behind it. */
export function paintFront(g: CanvasRenderingContext2D, k: Cabinet): void {
  const { x, y, cell, cols, rows, pad } = k;
  const w = cell * cols;
  const h = cell * rows;
  g.beginPath();
  g.roundRect(x - pad, y - pad * 0.8, w + pad * 2, h + pad * 1.8, cell * 0.26);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = centre(k, c, r);
      g.moveTo(p.x + cell * 0.4, p.y);
      g.arc(p.x, p.y, cell * 0.4, 0, Math.PI * 2, true);
    }
  }
  g.fillStyle = TEAL;
  g.fill('evenodd');
  // A lit top edge and a shaded lip in each hole
  g.strokeStyle = '#2aa79a';
  g.lineWidth = Math.max(1.5, cell * 0.045);
  g.beginPath();
  g.moveTo(x, y - pad * 0.8 + g.lineWidth / 2);
  g.lineTo(x + w, y - pad * 0.8 + g.lineWidth / 2);
  g.stroke();
  g.strokeStyle = DEEP;
  g.beginPath();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = centre(k, c, r);
      g.moveTo(p.x + cell * 0.41, p.y);
      g.arc(p.x, p.y, cell * 0.41, 0, Math.PI * 2);
    }
  }
  g.stroke();
}

/** A ring of bulbs round a hole. `lit` picks which ones are bright; all of them when it is null. */
export function drawBulbs(g: CanvasRenderingContext2D, x: number, y: number, r: number, size: number, lit: number | null): void {
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    g.beginPath();
    g.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, size, 0, Math.PI * 2);
    g.fillStyle = lit === null || (i + lit) % 2 === 0 ? BULB : '#8a6420';
    g.fill();
  }
}

/** The whole cabinet, for the results. */
export function paintPosition(g: CanvasRenderingContext2D, k: Cabinet, board: readonly number[], line: readonly number[] | null): void {
  paintBack(g, k);
  board.forEach((d, i) => {
    if (d < 0) return;
    const p = centre(k, i % k.cols, Math.floor(i / k.cols));
    g.globalAlpha = line && !line.includes(i) ? 0.4 : 1;
    drawToken(g, p.x, p.y, k.cell * 0.42, d);
  });
  g.globalAlpha = 1;
  paintFront(g, k);
  for (const i of line ?? []) {
    const p = centre(k, i % k.cols, Math.floor(i / k.cols));
    drawBulbs(g, p.x, p.y, k.cell * 0.42, Math.max(1.4, k.cell * 0.065), null);
  }
}
