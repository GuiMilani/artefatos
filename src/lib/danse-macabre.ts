// A danse macabre behind the page: the dead and the living alternate in a
// ring, hand in hand, turning slowly, with a corpse and graves in the middle.
// Figures are drawn as shapes on a small hidden canvas (two pixels per text
// cell each way), then every cell becomes a character by how dark it is.

const RAMP = ' .:-=+*#%@';
const COUNT = 10;
const TURN_MS = 70000; // one full turn of the ring
const BEAT_MS = 900; // one dance step

const INK = '#141414';
const BONE = '#f1eee6';
const CLOTH = ['#8a8680', '#5c5853', '#b3aea6'];
const SKIN = '#e2d8c8';

type Pt = [number, number];

export function danseMacabre(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  const css = getComputedStyle(document.body);
  const ink = css.getPropertyValue('--ink').trim() || '#111';
  const font = css.getPropertyValue('--mono').trim() || 'monospace';
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const off = document.createElement('canvas');
  const o = off.getContext('2d', { willReadFrequently: true })!;

  let w = 0;
  let h = 0;
  let dpr = 1;
  let fs = 7; // font size of the characters
  let cw = 4.2; // cell width
  let lh = 7; // cell height
  let cols = 0;
  let rows = 0;
  const fit = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    fs = w < 720 ? 4.2 : 5;
    ctx.font = `${fs}px ${font}`;
    cw = ctx.measureText('M').width || fs * 0.6;
    lh = fs * 1.02;
    cols = Math.ceil(w / cw);
    rows = Math.ceil(h / lh);
    off.width = cols * 2;
    off.height = rows * 2;
  };

  // ---------- drawing helpers, in page pixels ----------
  const line = (pts: Pt[], width: number, color = INK) => {
    o.strokeStyle = color;
    o.lineWidth = width;
    o.lineCap = 'round';
    o.lineJoin = 'round';
    o.beginPath();
    pts.forEach(([x, y], i) => (i ? o.lineTo(x, y) : o.moveTo(x, y)));
    o.stroke();
  };
  const dot = ([x, y]: Pt, r: number, fill = INK) => {
    o.fillStyle = fill;
    o.beginPath();
    o.arc(x, y, r, 0, Math.PI * 2);
    o.fill();
  };
  const polar = ([x, y]: Pt, len: number, a: number): Pt => [x + Math.sin(a) * len, y + Math.cos(a) * len];
  // an elbow or knee between two points, bent to one side
  const joint = (a: Pt, b: Pt, bend: number): Pt => {
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    return [mx - dy * bend, my + dx * bend];
  };
  // a bone: two thin parallel strokes, like a drawing of one
  const bone = (a: Pt, b: Pt, s: number) => {
    line([a, b], s * 0.026);
    dot(a, s * 0.02);
    dot(b, s * 0.02);
  };

  type Figure = { x: number; y: number; s: number; phase: number; dead: boolean; left: Pt | null; right: Pt | null };

  // where the shoulders sit, so neighbours know where to meet the hands
  const shoulders = (f: Figure): [Pt, Pt] => [
    [f.x - f.s * 0.1, f.y - f.s * 0.78],
    [f.x + f.s * 0.1, f.y - f.s * 0.78],
  ];

  const arms = (f: Figure, draw: (a: Pt, b: Pt, c: Pt) => void) => {
    const [ls, rs] = shoulders(f);
    const reach = f.s * 0.42;
    for (const [sh, target, side] of [[ls, f.left, -1], [rs, f.right, 1]] as [Pt, Pt | null, number][]) {
      let hand: Pt;
      if (target && Math.hypot(target[0] - sh[0], target[1] - sh[1]) < reach) hand = target;
      else hand = polar(sh, reach * 0.85, side * (1.9 + Math.sin(f.phase) * 0.3)); // raised, waving
      draw(sh, joint(sh, hand, side * 0.25), hand);
    }
  };

  const legs = (f: Figure): [Pt, Pt, Pt][] => {
    const { x, y, s, phase } = f;
    const hip: Pt = [x, y - s * 0.46];
    const kick = Math.sin(phase);
    const out: [Pt, Pt, Pt][] = [];
    for (const side of [-1, 1]) {
      const lift = Math.max(0, kick * side);
      const foot: Pt = [x + side * s * (0.09 + lift * 0.1), y - lift * s * 0.16];
      const h2: Pt = [hip[0] + side * s * 0.05, hip[1]];
      out.push([h2, joint(h2, foot, side * (0.12 + lift * 0.35)), foot]);
    }
    return out;
  };

  const skeleton = (f: Figure) => {
    const { x, y, s, phase } = f;
    const sway = Math.sin(phase) * s * 0.02;
    // legs
    for (const [hip, knee, foot] of legs(f)) {
      bone(hip, knee, s);
      bone(knee, foot, s);
      line([foot, [foot[0] + (foot[0] > x ? 1 : -1) * s * 0.05, foot[1]]], s * 0.025);
    }
    // pelvis
    const pv: Pt = [x + sway, y - s * 0.47];
    o.fillStyle = BONE;
    o.strokeStyle = INK;
    o.lineWidth = s * 0.014;
    o.beginPath();
    o.ellipse(pv[0], pv[1], s * 0.075, s * 0.04, 0, 0, Math.PI * 2);
    o.fill();
    o.stroke();
    dot(pv, s * 0.015);
    // spine
    const neck: Pt = [x + sway * 2, y - s * 0.82];
    line([pv, neck], s * 0.022);
    for (let k = 1; k < 9; k++) {
      const t = k / 9;
      dot([pv[0] + (neck[0] - pv[0]) * t, pv[1] + (neck[1] - pv[1]) * t], s * 0.013);
    }
    // ribcage
    for (let k = 0; k < 5; k++) {
      const ry = y - s * (0.75 - k * 0.04);
      const rw = s * (0.085 - Math.abs(k - 1.5) * 0.008);
      o.strokeStyle = INK;
      o.lineWidth = s * 0.016;
      o.beginPath();
      o.ellipse(neck[0], ry, rw, s * 0.018, 0, 0.15, Math.PI - 0.15);
      o.stroke();
    }
    line([[neck[0] - s * 0.1, neck[1] + s * 0.04], [neck[0] + s * 0.1, neck[1] + s * 0.04]], s * 0.016); // collarbones
    // arms
    arms(f, (sh, el, hd) => {
      bone(sh, el, s);
      bone(el, hd, s);
      dot(hd, s * 0.022);
    });
    // skull
    const head: Pt = [neck[0], neck[1] - s * 0.085];
    o.fillStyle = BONE;
    o.strokeStyle = INK;
    o.lineWidth = s * 0.016;
    o.beginPath();
    o.ellipse(head[0], head[1], s * 0.062, s * 0.07, 0, 0, Math.PI * 2);
    o.fill();
    o.stroke();
    // jaw
    o.beginPath();
    o.rect(head[0] - s * 0.032, head[1] + s * 0.045, s * 0.064, s * 0.035);
    o.fill();
    o.stroke();
    for (const sx of [-1, 1]) dot([head[0] + sx * s * 0.026, head[1] + s * 0.004], s * 0.022); // eye holes
    dot([head[0], head[1] + s * 0.03], s * 0.009); // nose
    for (let k = -1; k <= 1; k++) line([[head[0] + k * s * 0.015, head[1] + s * 0.048], [head[0] + k * s * 0.015, head[1] + s * 0.078]], s * 0.006);
  };

  const living = (f: Figure, cloth: string) => {
    const { x, y, s, phase } = f;
    const sway = Math.sin(phase) * s * 0.03;
    // feet under the hem
    for (const [, , foot] of legs(f)) line([foot, [foot[0] + (foot[0] > x ? 1 : -1) * s * 0.05, foot[1]]], s * 0.035);
    // skirt, swinging with the step
    o.fillStyle = cloth;
    o.strokeStyle = INK;
    o.lineWidth = s * 0.016;
    o.beginPath();
    o.moveTo(x - s * 0.07, y - s * 0.5);
    o.quadraticCurveTo(x - s * 0.2 + sway, y - s * 0.2, x - s * 0.21 + sway * 1.6, y - s * 0.04);
    o.quadraticCurveTo(x + sway, y + s * 0.01, x + s * 0.21 + sway * 1.6, y - s * 0.04);
    o.quadraticCurveTo(x + s * 0.2 + sway, y - s * 0.2, x + s * 0.07, y - s * 0.5);
    o.closePath();
    o.fill();
    o.stroke();
    // folds
    for (const k of [-0.1, 0, 0.1]) line([[x + k * s * 0.4, y - s * 0.45], [x + k * s * 1.5 + sway, y - s * 0.06]], s * 0.008);
    // apron
    o.fillStyle = '#e9e5dc';
    o.beginPath();
    o.moveTo(x - s * 0.06, y - s * 0.48);
    o.lineTo(x + s * 0.06, y - s * 0.48);
    o.lineTo(x + s * 0.08 + sway, y - s * 0.16);
    o.lineTo(x - s * 0.08 + sway, y - s * 0.16);
    o.closePath();
    o.fill();
    o.stroke();
    // bodice
    o.fillStyle = '#3c3935';
    o.beginPath();
    o.moveTo(x - s * 0.1, y - s * 0.79);
    o.lineTo(x + s * 0.1, y - s * 0.79);
    o.lineTo(x + s * 0.07, y - s * 0.49);
    o.lineTo(x - s * 0.07, y - s * 0.49);
    o.closePath();
    o.fill();
    o.stroke();
    // sleeves and hands
    arms(f, (sh, el, hd) => {
      line([sh, el, hd], s * 0.05);
      line([sh, el, hd], s * 0.03, cloth);
      dot(hd, s * 0.022, SKIN);
    });
    // ruff collar
    o.fillStyle = '#f4f1ea';
    o.beginPath();
    o.ellipse(x, y - s * 0.8, s * 0.06, s * 0.02, 0, 0, Math.PI * 2);
    o.fill();
    o.stroke();
    // head with a cap
    const head: Pt = [x, y - s * 0.885];
    o.fillStyle = SKIN;
    o.beginPath();
    o.ellipse(head[0], head[1], s * 0.052, s * 0.064, 0, 0, Math.PI * 2);
    o.fill();
    o.stroke();
    o.fillStyle = '#2a2724';
    o.beginPath();
    o.ellipse(head[0], head[1] - s * 0.03, s * 0.058, s * 0.04, 0, Math.PI, Math.PI * 2);
    o.fill();
    for (const sx of [-1, 1]) dot([head[0] + sx * s * 0.02, head[1] + s * 0.005], s * 0.007);
    line([[head[0] - s * 0.015, head[1] + s * 0.035], [head[0] + s * 0.015, head[1] + s * 0.035]], s * 0.006);
  };

  // the dead one lying on the ground, head to the left
  const corpse = (x: number, y: number, s: number) => {
    const head: Pt = [x - s * 0.42, y - s * 0.05];
    const pelvis: Pt = [x + s * 0.02, y - s * 0.03];
    line([head, pelvis], s * 0.022);
    for (let k = 0; k < 5; k++) {
      const rx = head[0] + s * (0.1 + k * 0.045);
      o.strokeStyle = INK;
      o.lineWidth = s * 0.016;
      o.beginPath();
      o.ellipse(rx, y - s * 0.045, s * 0.016, s * (0.06 - Math.abs(k - 1.5) * 0.006), 0, 0, Math.PI * 2);
      o.stroke();
    }
    for (const side of [-1, 1]) {
      const knee: Pt = [x + s * 0.22, y - s * (0.03 + side * 0.03) - s * 0.04];
      const foot: Pt = [x + s * 0.44, y - s * (0.02 + side * 0.02)];
      bone([pelvis[0], pelvis[1] + side * s * 0.02], knee, s);
      bone(knee, foot, s);
      const el: Pt = [head[0] + s * 0.18, y - s * (0.05 + side * 0.07)];
      bone([head[0] + s * 0.1, y - s * 0.05 + side * s * 0.02], el, s);
      bone(el, [pelvis[0] - s * 0.02, y - s * (0.04 + side * 0.06)], s);
    }
    o.fillStyle = BONE;
    o.strokeStyle = INK;
    o.lineWidth = s * 0.016;
    o.beginPath();
    o.ellipse(head[0], head[1], s * 0.07, s * 0.06, 0, 0, Math.PI * 2);
    o.fill();
    o.stroke();
    for (const sy of [-1, 1]) dot([head[0] - s * 0.005, head[1] + sy * s * 0.024], s * 0.019);
  };

  const cross = (x: number, y: number, s: number) => {
    line([[x, y], [x, y - s]], s * 0.14);
    line([[x - s * 0.3, y - s * 0.7], [x + s * 0.3, y - s * 0.7]], s * 0.14);
  };

  // ---------- one frame ----------
  const draw = (t: number) => {
    const phone = w < 720;
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.fillStyle = '#fff';
    o.fillRect(0, 0, off.width, off.height);
    o.setTransform(2 / cw, 0, 0, 2 / lh, 0, 0);

    // a little right of centre
    const cx = w * (phone ? 0.55 : 0.62);
    const cy = h * (phone ? 0.6 : 0.58);
    const rx = Math.min(w * (phone ? 0.36 : 0.19), 300);
    const ry = rx * 0.3;
    const size = phone ? 120 : 165; // height of a front figure

    const turn = still ? 0 : ((t % TURN_MS) / TURN_MS) * Math.PI * 2;
    const beat = still ? 0 : (t / BEAT_MS) * Math.PI;

    const ring: (Figure & { depth: number; i: number })[] = Array.from({ length: COUNT }, (_, i) => {
      const a = turn + (i / COUNT) * Math.PI * 2;
      const depth = (Math.cos(a) + 1) / 2;
      const s = size * (0.6 + depth * 0.4);
      return {
        i, depth, s,
        x: cx + Math.sin(a) * rx,
        y: cy + Math.cos(a) * ry - Math.abs(Math.sin(beat + i)) * s * 0.03,
        phase: beat + i * 1.3,
        dead: i % 2 === 0,
        left: null, right: null,
      };
    });
    // neighbours meet halfway between their shoulders
    ring.forEach((f, i) => {
      const g = ring[(i + 1) % COUNT];
      const [a, b] = f.x < g.x ? [f, g] : [g, f];
      const hand: Pt = [(shoulders(a)[1][0] + shoulders(b)[0][0]) / 2, (shoulders(a)[1][1] + shoulders(b)[0][1]) / 2 + size * 0.05];
      a.right = hand;
      b.left = hand;
    });

    for (const [px, py] of [[-0.6, -0.3], [0.55, -0.45], [-0.3, 0.4], [0.45, 0.35]]) cross(cx + px * rx, cy + py * ry, size * 0.1);
    const order = [...ring].sort((a, b) => a.depth - b.depth);
    const back = order.filter((f) => f.depth < 0.5);
    const front = order.filter((f) => f.depth >= 0.5);
    const paint = (f: (typeof ring)[number]) => {
      o.globalAlpha = 0.55 + f.depth * 0.45; // the far side fades
      if (f.dead) skeleton(f);
      else living(f, CLOTH[(f.i >> 1) % CLOTH.length]);
      o.globalAlpha = 1;
    };
    back.forEach(paint);
    corpse(cx, cy - ry * 0.1, size * 0.8);
    front.forEach(paint);

    // ---------- to text ----------
    const px = o.getImageData(0, 0, off.width, off.height).data;
    const W2 = off.width;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.font = `${fs}px ${font}`;
    ctx.textBaseline = 'top';
    ctx.fillStyle = ink;
    ctx.globalAlpha = 0.62;
    for (let r = 0; r < rows; r++) {
      let line = '';
      let any = false;
      for (let c = 0; c < cols; c++) {
        let sum = 0;
        for (let dy = 0; dy < 2; dy++)
          for (let dx = 0; dx < 2; dx++) {
            const k = ((r * 2 + dy) * W2 + c * 2 + dx) * 4;
            sum += px[k] * 0.3 + px[k + 1] * 0.59 + px[k + 2] * 0.11;
          }
        const dark = 1 - sum / (4 * 255);
        const ch = dark < 0.04 ? ' ' : RAMP[Math.min(RAMP.length - 1, 1 + Math.floor(Math.pow(dark, 0.75) * (RAMP.length - 1)))];
        if (ch !== ' ') any = true;
        line += ch;
      }
      if (any) ctx.fillText(line, 0, r * lh);
    }
    ctx.globalAlpha = 1;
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
    // about 15 frames a second is enough for a slow ring
    if (t - last > 66) {
      last = t;
      draw(t);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
