type Point = readonly [number, number];

export interface HeartScene {
  name: string;
  duration: number;
  still: number;
  draw(ctx: CanvasRenderingContext2D, timeSeconds: number): void;
}

const colors = {
  rose: '#e75789',
  petal: '#ffaab7',
  red: '#aa2b50',
  gold: '#f0ab50',
  cream: '#fff1c0',
  ink: '#3b213c',
  pearl: '#fff6f6',
};
let heartPath: Path2D | undefined;

const art = {
  heart(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, {angle = 0, alpha = 1, color = colors.rose, gloss = true, outline = false} = {}) {
    if (alpha <= 0 || size <= 0) return;
    const path = heartPath ??= new Path2D('M0 .44 C-.06 .40 -.49 .14 -.49 -.13 C-.49 -.40 -.20 -.50 0 -.25 C.20 -.50 .49 -.40 .49 -.13 C.49 .14 .06 .40 0 .44 Z');
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(size, size);
    ctx.lineJoin = 'round';
    if (outline) {
      ctx.strokeStyle = color;
      ctx.lineWidth = .028;
      ctx.stroke(path);
    } else {
      ctx.fillStyle = color;
      ctx.fill(path);
      ctx.strokeStyle = colors.ink;
      ctx.lineWidth = .023;
      ctx.stroke(path);
      if (gloss) {
        ctx.save();
        ctx.clip(path);
        const light = ctx.createLinearGradient(-.23, -.4, .28, .33);
        light.addColorStop(0, colors.pearl);
        light.addColorStop(1, colors.red);
        ctx.globalAlpha *= .23;
        ctx.fillStyle = light;
        ctx.fillRect(-.5, -.52, 1, 1);
        ctx.restore();
        ctx.beginPath();
        ctx.moveTo(-.36, -.20);
        ctx.bezierCurveTo(-.34, -.29, -.25, -.32, -.16, -.29);
        ctx.globalAlpha *= .8;
        ctx.lineWidth = .026;
        ctx.lineCap = 'round';
        ctx.strokeStyle = colors.pearl;
        ctx.stroke();
      }
    }
    ctx.restore();
  },
  star(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string, alpha = 1, angle = 0) {
    if (alpha <= 0 || radius <= 0) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const a = i * Math.PI / 4 - Math.PI / 2;
      const r = radius * (i % 2 ? .26 : 1);
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  },
  line(ctx: CanvasRenderingContext2D, points: readonly Point[], color: string, strokeWidth = 1, alpha = 1) {
    if (alpha <= 0 || points.length < 2) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (const [x, y] of points.slice(1)) ctx.lineTo(x, y);
    ctx.strokeStyle = color;
    ctx.lineWidth = strokeWidth;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  },
  ring(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string, strokeWidth = 1, alpha = 1, angle = 0) {
    if (alpha <= 0 || rx <= 0 || ry <= 0) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = strokeWidth;
    ctx.stroke();
    ctx.restore();
  }
};

const tau = 2 * Math.PI;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const progress = (t: number, from: number, to: number) => clamp((t - from) / (to - from));
const out = (x: number) => 1 - (1 - x) ** 3;
const smooth = (x: number) => x * x * (3 - 2 * x);
const pulse = (t: number, at: number, decay: number) => {
  const p = progress(t, at, at + decay);
  return Math.sin(Math.PI * p) * (1 - p);
};

function polygon(ctx: CanvasRenderingContext2D, points: readonly Point[], fill: string, alpha = 1) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function heartbeat(ctx: CanvasRenderingContext2D, t: number) {
  const { rose, red, petal, cream, gold } = colors;
  const lift = out(progress(t, 0, 0.34));
  const fade = 1 - smooth(progress(t, 2.05, 2.74));
  const beat = pulse(t, 0.38, 0.49) + 0.72 * pulse(t, 0.90, 0.44);
  const x = 0;
  const y = 27 - 39 * lift - 10 * smooth(progress(t, 1.35, 2.74));
  const size = 64 * lift * (1 + 0.48 * beat);
  for (const [at, force] of [[0.50, 1], [1.00, 0.72]]) {
    if (t < at) continue;
    const expansion = progress(t, at, at + 0.88);
    art.heart(ctx, x, y, 66 + 104 * out(expansion), {
      color: force === 1 ? petal : gold, alpha: 0.72 * force * (1 - expansion) ** 1.7,
      outline: true, gloss: false,
    });
  }
  if (size > 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1 + 0.13 * beat, 1 - 0.23 * beat);
    art.heart(ctx, 0, 0, size, { color: rose, alpha: lift * fade });
    ctx.restore();
  }
  const rays = [[-66, -30], [58, -35], [-69, 25], [65, 20], [-28, -66], [24, 52]];
  rays.forEach(([dx, dy], index) => {
    const at = (index % 2 === 0 ? 0.51 : 1.00) + index * 0.014;
    const p = progress(t, at, at + 0.82);
    if (p <= 0 || p >= 1) return;
    const distance = 0.53 + 0.65 * out(p);
    const alpha = Math.sin(Math.PI * p) ** 0.7;
    const px = x + dx * distance;
    const py = y + dy * distance;
    if (index < 4) art.line(ctx, [[px, py], [px + dx * 0.13, py + dy * 0.13]], cream, 1.7, alpha);
    else art.heart(ctx, px, py, 12, { angle: dx / 90, color: index === 4 ? petal : red, alpha, gloss: false });
  });
}

// Both threads draw from the notch and meet at the tip before tying the knot.
function ribbonPoint(side: number, p: number): Point {
  const a = Math.PI * p;
  const x = side * 56 * Math.sin(a) ** 3;
  const y = -3.3 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) - 4;
  return [x, y];
}

function ribbon(ctx: CanvasRenderingContext2D, t: number) {
  const { rose, petal, gold, cream, ink } = colors;
  const fade = 1 - smooth(progress(t, 2.23, 2.92));
  const drift = -9 * smooth(progress(t, 1.35, 2.90));
  ctx.save();
  ctx.translate(0, -19 + drift);
  for (const side of [-1, 1]) {
    const start = side === -1 ? 0.02 : 0.16;
    const end = side === -1 ? 0.86 : 1.00;
    const tip = smooth(progress(t, start, end));
    const retract = smooth(progress(t, 2.36, 2.94));
    if (tip <= retract) continue;
    const points = Array.from({ length: 46 }, (_, i) => ribbonPoint(side, retract + (tip - retract) * i / 45));
    art.line(ctx, points, ink, 13, 0.38 * fade);
    art.line(ctx, points, side < 0 ? rose : petal, 9, fade);
    art.line(ctx, points.map(([x, y]) => [x + 0.5, y - 2]), cream, 1.45, 0.76 * fade);
    if (tip < 1) {
      const [x, y] = points[points.length - 1];
      art.star(ctx, x, y, 7, cream, fade, 0.17);
    }
  }

  if (t > 0.98) {
    const tie = out(progress(t, 1.00, 1.42));
    const bowY = 49;
    for (const side of [-1, 1]) {
      const loop = Array.from({ length: 29 }, (_, i): Point => {
        const p = (i / 28) * tau * tie;
        return [side * (1 - Math.cos(p)) * 14, bowY - (1 - Math.cos(p)) * 4 - 6 * Math.sin(p)];
      });
      art.line(ctx, loop, gold, 3.6, fade);
      const tail: Point[] = [[0, bowY], [side * 9 * tie, bowY + 11 * tie], [side * 22 * tie, bowY + 17 * tie]];
      art.line(ctx, tail, gold, 3.3, fade * tie);
    }
    art.heart(ctx, 0, bowY, 14 * tie, { color: rose, alpha: fade * tie });
    for (const [x, y, delay, size] of [[-72, -14, 1.09, 8], [69, -40, 1.30, 7], [48, 13, 1.55, 4]]) {
      const p = progress(t, delay, delay + 0.70);
      if (p > 0 && p < 1) art.star(ctx, x, y - 11 * p, size * Math.sin(Math.PI * p), cream, fade, 0.25);
    }
  }
  ctx.restore();
}

function cometPoint(t: number, polarity: number): Point {
  const p = smooth(clamp(t));
  const radius = 87 * (1 - p ** 1.85);
  const angle = 2.70 - p * tau * 0.82 + (polarity < 0 ? Math.PI : 0);
  return [Math.cos(angle) * radius, Math.sin(angle) * radius * 0.62 - 17];
}

function join(ctx: CanvasRenderingContext2D, t: number) {
  const { rose, petal, cream, gold, red } = colors;
  const collideAt = 1.12;
  if (t <= collideAt) {
    for (const side of [-1, 1]) {
      const fadeIn = out(progress(t, 0, 0.23));
      const color = side < 0 ? rose : petal;
      const shrink = 1 - 0.35 * progress(t, 0.9, collideAt);
      const point = (back: number) => cometPoint((t - back) / collideAt, side);
      for (let i = 11; i >= 1; i--) {
        const delay = i * 0.022;
        if (t <= delay) continue;
        const [x, y] = point(delay);
        const previous = point(delay + 0.023);
        art.line(ctx, [previous, [x, y]], color, 4.5 * (1 - i / 12), 0.78 * fadeIn * (1 - i / 12));
        if (i % 3 === 0) art.star(ctx, x, y, 4 - i / 4, cream, 0.42 * fadeIn);
      }
      const [x, y] = point(0);
      const [px, py] = point(0.02);
      art.heart(ctx, x, y, (28 + 5 * side) * fadeIn * shrink, {
        angle: clamp((x - px) / 8 + 0.5) - 0.5 + (y - py) * 0.05,
        color, alpha: fadeIn,
      });
    }
  }

  if (t >= collideAt) {
    const p = t - collideAt;
    const rise = out(progress(p, 0, 0.39));
    const fade = 1 - smooth(progress(p, 1.10, 1.68));
    const stretch = pulse(p, 0.06, 0.43);
    const y = -17 - 22 * rise - 17 * smooth(progress(p, 0.86, 1.68));
    art.heart(ctx, 0, y, 68 * rise * (1 + 0.42 * stretch), { angle: 0.16 * (1 - rise), color: red, alpha: fade * rise });
    const spill = out(progress(p, 0.02, 0.80));
    art.ring(ctx, 0, -17, 3 + 83 * spill, 2 + 46 * spill, petal, 1.6, (1 - spill) * 0.75, -0.26);
    for (let i = 0; i < 9; i++) {
      const delay = 0.02 + (i % 3) * 0.06;
      const q = progress(p, delay, delay + 0.86);
      if (q <= 0 || q >= 1) continue;
      const a = i / 9 * tau + 0.25;
      const radius = 18 + (54 + (i % 3) * 9) * out(q);
      const x = Math.cos(a) * radius;
      const py = -17 + Math.sin(a) * radius * 0.66 - 9 * q;
      art.star(ctx, x, py, (3.5 + i % 3) * (1 - q), i % 2 ? cream : gold, Math.sin(Math.PI * q) ** 0.6, a);
    }
  }
}

function origami(ctx: CanvasRenderingContext2D, t: number) {
  const { rose, petal, red, cream, gold, pearl, ink } = colors;
  const unfold = smooth(progress(t, 0.18, 0.85));
  const settle = out(progress(t, 0.78, 1.16));
  const turn = smooth(progress(t, 1.81, 2.49));
  const appear = out(progress(t, 0, 0.25));
  const opacity = appear * (1 - smooth(progress(t, 2.34, 2.64)));
  ctx.save();
  ctx.translate(0, 15 - 45 * out(progress(t, 0, 0.90)) - 19 * turn);
  ctx.rotate(-0.33 * (1 - unfold) + 0.10 * pulse(t, 0.76, 0.53) - 0.55 * turn);
  for (const side of [-1, 1]) {
    const delay = side < 0 ? 0 : 0.12;
    const open = smooth(progress(t, 0.09 + delay, 0.81 + delay));
    const sx = Math.max(0.045, (0.12 + 0.88 * open) * Math.abs(Math.cos(turn * Math.PI / 2)));
    const point = ([x, y]: Point): Point => [side * x * sx, y + side * x * (1 - open) * 0.39];
    const crease: Point = [0, 8];
    const notch: Point = [0, -16];
    const inner: Point = [17, -34];
    const crown: Point = [36, -39];
    const outer: Point = [51, -26];
    const sideEdge: Point = [48, -6];
    const lower: Point = [35, 12];
    const tip: Point = [0, 42];
    const edge = [notch, inner, crown, outer, sideEdge, lower, tip, notch];
    const facets: [Point[], string][] = [
      [[notch, inner, crown, crease], side < 0 ? petal : rose],
      [[crown, outer, sideEdge, crease], side < 0 ? cream : petal],
      [[sideEdge, lower, tip, crease], side < 0 ? red : rose],
      [[notch, crease, tip], side < 0 ? rose : red],
    ];
    for (const [points, color] of facets) polygon(ctx, points.map(point), color, opacity);
    art.line(ctx, edge.map(point), ink, 1.5, opacity * 0.55);
    art.line(ctx, [crown, crease, sideEdge].map(point), pearl, 1, opacity * (0.18 + (1 - open) * 0.32));
  }
  art.line(ctx, [[0, -16], [0, 42]], pearl, 1.2, opacity * (0.68 - 0.26 * settle));
  if (t > 0.88 && t < 1.65) {
    const sweep = progress(t, 0.88, 1.65);
    art.star(ctx, -42 + 86 * sweep, -25 + 9 * Math.sin(Math.PI * sweep), 10 * Math.sin(Math.PI * sweep), cream, opacity, 0.2);
  }
  ctx.restore();

  for (let i = 0; i < 6; i++) {
    const p = progress(t, 2.31 + i * 0.034, 2.95);
    if (p <= 0 || p >= 1) continue;
    const dx = (i - 2.5) * 24;
    const x = dx * out(p);
    const y = -52 + (i % 2 ? 25 : -19) * p + 23 * p ** 2;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((i - 2) * (0.7 + p * 1.3));
    polygon(ctx, [[-4, -3], [7, -2], [1, 6]], [rose, petal, gold][i % 3], Math.sin(Math.PI * p) ** 0.75);
    ctx.restore();
  }
}

function balloons(ctx: CanvasRenderingContext2D, t: number) {
  const { rose, petal, red, cream, gold, pearl } = colors;
  const designs = [
    { x: -50, y: -10, size: 42, delay: 0.12, color: petal, angle: -0.25, drift: -27 },
    { x: 50, y: -22, size: 37, delay: 0.23, color: red, angle: 0.28, drift: 30 },
    { x: 0, y: -57, size: 54, delay: 0, color: rose, angle: -0.07, drift: 5 },
  ];
  const release = smooth(progress(t, 1.42, 2.64));
  const knotY = 58 - 18 * out(progress(t, 0, 0.8));
  designs.forEach(({ x, y, size, delay, color, angle, drift }, i) => {
    const p = out(progress(t, delay, delay + 0.83));
    const float = progress(t, 1.43 + i * 0.10, 3.0);
    const px = x * p + 5 * Math.sin(t * 3.6 + i) * p + drift * release;
    const py = 52 + (y - 52) * p - (58 + i * 10) * smooth(float) + 4 * Math.sin(t * 3.4 + i) * p;
    const alpha = p * (1 - smooth(progress(t, 2.36 + i * 0.07, 2.98)));
    if (p <= 0 || alpha <= 0) return;
    const heartSize = size * p * (1 + 0.20 * pulse(t, delay + 0.31, 0.47));
    const sx = px - heartSize * angle * 0.38;
    const sy = py + heartSize * 0.36;
    const string = Array.from({ length: 28 }, (_, n): Point => {
      const along = n / 27;
      const bundledX = sx * (1 - along);
      const freeX = sx + Math.sin(along * 5.3 - t * 7 + i) * (9 + along * 4) * along;
      const bundledY = sy + (knotY - sy) * along;
      const freeY = sy + (37 + i * 5) * along;
      return [bundledX + (freeX - bundledX) * release, bundledY + (freeY - bundledY) * release];
    });
    art.line(ctx, string, pearl, 1.0, alpha * 0.83);
    polygon(ctx, [[sx, sy - 2], [sx + 3, sy + 4], [sx - 3, sy + 4]], color, alpha);
    art.heart(ctx, px, py, heartSize, { angle: angle + Math.sin(t * 3.8 + i) * 0.09, color, alpha });
  });
  const bow = out(progress(t, 0.45, 0.92)) * (1 - smooth(progress(t, 1.32, 1.66)));
  if (bow > 0) {
    art.line(ctx, [[0, knotY], [-13 * bow, knotY - 5], [-13 * bow, knotY + 4], [0, knotY], [11 * bow, knotY - 4], [11 * bow, knotY + 3], [0, knotY]], gold, 2.2, bow);
    art.line(ctx, [[-7, knotY + 10], [0, knotY], [6, knotY + 11]], gold, 2, bow);
  }
  const twinkle = progress(t, 1.48, 2.08);
  if (twinkle > 0 && twinkle < 1) art.star(ctx, 2, knotY - 7 * twinkle, 8 * Math.sin(Math.PI * twinkle), cream, 1 - twinkle, 0.2);
}

export const heartScenes: readonly HeartScene[] = [
  { name: 'ハートの鼓動', duration: 2.75, still: 0.60, draw: heartbeat },
  { name: 'リボン結び', duration: 2.96, still: 1.42, draw: ribbon },
  { name: 'ふたつの流れ星', duration: 2.83, still: 1.54, draw: join },
  { name: '折り紙ハート', duration: 2.96, still: 1.21, draw: origami },
  { name: 'ハート風船', duration: 3.00, still: 1.17, draw: balloons },
];
