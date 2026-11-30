// A ring of skeletons and the living dancing hand in hand, drawn as text
// on a fixed canvas behind the page. The ring is seen from above at an angle:
// skeletons at the back are smaller and fainter, the front ones hide them.

type Frame = string[];

const W = 9; // every row is this wide

// Each figure has two poses; arms reach out to hold the neighbours' hands.
const SKELETON: Frame[] = [
  [
    '   .-.   ',
    '  (o o)  ',
    '   |=|   ',
    '__/|#|\\__',
    '   |#|   ',
    '   /^\\   ',
    '  /   \\  ',
    ' _\\   /_ ',
  ],
  [
    '   .-.   ',
    '  (o o)  ',
    '\\_ |=| _/',
    '  \\|#|/  ',
    '   |#|   ',
    '   /^\\   ',
    '  |   \\  ',
    '  ~    \\_',
  ],
];

const LIVING: Frame[] = [
  [
    '   ,@,   ',
    '   (")   ',
    '   /V\\   ',
    '__/|:|\\__',
    '  /:::\\  ',
    ' /:::::\\ ',
    '/:::::::\\',
    '  "   "  ',
  ],
  [
    '   ,@,   ',
    '   (")   ',
    '\\_ /V\\ _/',
    '  \\|:|/  ',
    '  /:::\\  ',
    ' /:::::\\ ',
    '/:::::::\\',
    '   " "   ',
  ],
];

// the dead one lying in the middle of the ring
const CORPSE: Frame = [
  ' .-.  __ ___ ___ __  ',
  '(x x)=|#|=========<  ',
  " '-'  ~~ ~~~ ~~~ ~~  ",
];

// graves on the ground inside the ring, as fractions of its radii
const CROSSES = [
  [-0.55, -0.35], [0.5, -0.4], [-0.75, 0.15], [0.7, 0.2], [-0.2, 0.55], [0.3, 0.6],
];

const HAND_ROW = 3; // row of the hands, counted from the top of a pose
const COUNT = 12;
const TURN_MS = 60000; // one full turn of the ring
const STEP_MS = 420; // one dance step

export function danseMacabre(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  const css = getComputedStyle(document.body);
  const paper = css.getPropertyValue('--paper').trim() || '#f6f6f4';
  const ink = css.getPropertyValue('--grey').trim() || '#a9a9a6';
  const font = css.getPropertyValue('--mono').trim() || 'monospace';
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let w = 0;
  let h = 0;
  let dpr = 1;
  const fit = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  };

  // Draw a block of text centred on x with its bottom on y; every cell that
  // holds a character is painted with the paper first, so nearer skeletons
  // cover the ones behind.
  const block = (rows: Frame, x: number, y: number, size: number, alpha: number, flip = false) => {
    const cw = size * 0.6;
    const lh = size * 1.05;
    const left = x - (rows[0].length * cw) / 2;
    const top = y - rows.length * lh;
    ctx.font = `${size}px ${font}`;
    rows.forEach((row, r) => {
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        if (ch === ' ') continue;
        const cx = left + (flip ? row.length - 1 - c : c) * cw;
        const cy = top + r * lh;
        ctx.globalAlpha = 1;
        ctx.fillStyle = paper;
        ctx.fillRect(cx - 0.5, cy, cw + 1, lh);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = ink;
        ctx.fillText(ch, cx, cy);
      }
    });
    ctx.globalAlpha = 1;
  };

  type Spot = { i: number; x: number; y: number; depth: number };
  let size = 12;
  const scaleOf = (f: Spot) => 0.62 + f.depth * 0.38;
  const alphaOf = (depth: number) => 0.45 + depth * 0.55;
  const hopOf = (f: Spot, step: number) => ((step + f.i) % 2 ? -size * 0.25 : 0);
  const poseOf = (f: Spot, step: number) => (f.i % 2 ? LIVING : SKELETON)[(step + f.i) % 2];

  const dancer = (f: Spot, step: number) => {
    const s = size * scaleOf(f);
    block(poseOf(f, step), f.x, f.y + hopOf(f, step), s, alphaOf(f.depth));
  };

  // a sagging line between two neighbours' hands
  const hands = (a: Spot, b: Spot, step: number) => {
    const rows = SKELETON[0].length;
    const handY = (f: Spot) => f.y + hopOf(f, step) - (rows - HAND_ROW - 0.5) * size * scaleOf(f) * 1.05;
    const reach = (f: Spot) => (W / 2) * size * scaleOf(f) * 0.6;
    const dir = Math.sign(b.x - a.x) || 1;
    const x0 = a.x + dir * reach(a);
    const x1 = b.x - dir * reach(b);
    // too far apart to hold hands: the ring is seen edge-on there
    if ((x1 - x0) * dir <= 0 || Math.abs(x1 - x0) > reach(a) * 2.2) return;
    const ay = handY(a);
    const by = handY(b);
    const s = size * ((scaleOf(a) + scaleOf(b)) / 2);
    const n = Math.max(1, Math.round(Math.abs(x1 - x0) / (s * 0.6)));
    ctx.font = `${s}px ${font}`;
    ctx.globalAlpha = alphaOf((a.depth + b.depth) / 2);
    ctx.fillStyle = ink;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const y = ay + (by - ay) * t + Math.sin(t * Math.PI) * s * 0.3 - s * 0.5;
      ctx.fillText(k % 2 ? '-' : '~', x0 + (x1 - x0) * t - s * 0.3, y);
    }
    ctx.globalAlpha = 1;
  };

  const draw = (t: number) => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.textBaseline = 'top';

    const phone = w < 720;
    size = phone ? 10 : 14;
    // a little to the right of centre
    const cx = w * (phone ? 0.55 : 0.62);
    const cy = h * (phone ? 0.6 : 0.56);
    const rx = Math.min(w * (phone ? 0.4 : 0.27), 440);
    const ry = rx * 0.34;

    const turn = still ? 0 : ((t % TURN_MS) / TURN_MS) * Math.PI * 2;
    const step = still ? 0 : Math.floor(t / STEP_MS);

    const ring: Spot[] = Array.from({ length: COUNT }, (_, i) => {
      const a = turn + (i / COUNT) * Math.PI * 2;
      return { i, x: cx + Math.sin(a) * rx, y: cy + Math.cos(a) * ry, depth: (Math.cos(a) + 1) / 2 };
    });

    // graves on the ground first
    for (const [px, py] of CROSSES) block(['+'], cx + px * rx, cy + py * ry + size, size * 0.9, 0.7);
    const layers = ring.map((f) => ({ depth: f.depth, paint: () => dancer(f, step) }));
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % COUNT];
      layers.push({ depth: Math.min(a.depth, b.depth) - 0.01, paint: () => hands(a, b, step) });
    });
    layers.push({ depth: 0.5, paint: () => block(CORPSE, cx, cy + size * 1.6, size * 0.9, 0.9) });
    layers.sort((a, b) => a.depth - b.depth).forEach((l) => l.paint());
  };

  fit();
  if (still) {
    draw(0);
    window.addEventListener('resize', () => { fit(); draw(0); });
    return;
  }
  window.addEventListener('resize', fit);
  let last = 0;
  const loop = (t: number) => {
    // about 20 frames a second is enough for a slow ring
    if (t - last > 50) {
      last = t;
      draw(t);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

