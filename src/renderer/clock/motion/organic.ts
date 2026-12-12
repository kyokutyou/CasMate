import type { MotionFrame } from './frame';
import { drawFaceDate } from './draw-face-date';

const tau = Math.PI * 2;
const period = (value: number, max: number) => ((value % max) + max) % max;
const ease = (value: number) => value * value * (3 - 2 * value);
const noise = (seed: number) => {
  const v = Math.sin(seed * 97.17 + 8.32) * 45893.53;
  return v - Math.floor(v);
};

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, tau);
  ctx.fillStyle = color;
  ctx.fill();
}

type CurvePoints = [number, number, number, number, number, number, number, number];

function curve(ctx: CanvasRenderingContext2D, points: CurvePoints, color: string, width: number) {
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  ctx.bezierCurveTo(points[2], points[3], points[4], points[5], points[6], points[7]);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

// Each side of exactly the same wave is used as a glyph mask.
function waterMask(
  ctx: CanvasRenderingContext2D, width: number, height: number, level: number, time: number, below: boolean,
) {
  const edge = below ? 10 : -height;
  ctx.beginPath();
  ctx.moveTo(-width / 2 - 2, edge);
  for (let x = -width / 2 - 2; x <= width / 2 + 4; x += 2) {
    const wave = Math.sin(x / 11 + time * 10) * 3.7 + Math.cos(x / 6 - time * 3) * 1.1;
    ctx.lineTo(x, level + wave);
  }
  ctx.lineTo(width / 2 + 4, edge);
  ctx.closePath();
  ctx.clip();
}

function waterDigit(
  ctx: CanvasRenderingContext2D, frame: MotionFrame, index: number,
  x: number, baseline: number, width: number, size: number,
) {
  ctx.save();
  ctx.translate(x, baseline);
  ctx.textAlign = 'center';
  ctx.font = `600 ${size}px "Segoe UI", Arial, sans-serif`;
  const light = ctx.createLinearGradient(0, -size * 0.8, 0, 0);
  light.addColorStop(0, '#ffffff');
  light.addColorStop(0.63, '#dafffa');
  light.addColorStop(1, '#83dcdf');
  const next = frame.time[index];
  const last = frame.prevTime[index];
  const progress = frame.reduced ? 1 : Math.min(frame.phase / 0.67, 1);
  ctx.fillStyle = light;
  if (next === last || progress === 1) {
    ctx.fillText(next, 0, 0);
  } else {
    const level = 7 - ease(progress) * (size + 15);
    ctx.save();
    waterMask(ctx, width, size + 8, level, frame.elapsed, false);
    ctx.fillStyle = '#b5edea';
    ctx.fillText(last, 0, 0);
    ctx.restore();
    ctx.save();
    waterMask(ctx, width, size + 8, level, frame.elapsed, true);
    ctx.fillText(next, 0, 0);
    const crest = ctx.createLinearGradient(0, level - 4, 0, level + 12);
    crest.addColorStop(0, '#d4fffd');
    crest.addColorStop(0.4, '#34f5e3');
    crest.addColorStop(1, 'rgba(52,245,227,0)');
    ctx.fillStyle = crest;
    ctx.fillText(next, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function jelly(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, time: number) {
  ctx.save();
  ctx.translate(x + Math.sin(time * 0.57) * 4, y + Math.cos(time * 0.63) * 4);
  ctx.rotate(0.28);
  ctx.scale(scale, scale);
  const pulse = Math.sin(time * 2.1);
  const radius = 38 + 2.6 * pulse;
  for (let i = 0; i < 13; i++) {
    const pos = (i - 6) / 6, length = 42 + (1 - Math.abs(pos)) * 37 + noise(i) * 16;
    ctx.beginPath();
    for (let z = 0; z < length; z += 2) {
      const xx = pos * (radius - 5) + z * 0.06 + Math.sin(z / 12 - time * 2 + i * 0.4) * (z / length) * 7;
      if (z === 0) ctx.moveTo(xx, 0); else ctx.lineTo(xx, z);
    }
    ctx.strokeStyle = i % 3 ? 'rgba(141,241,222,0.38)' : 'rgba(224,255,228,0.62)';
    ctx.lineWidth = i % 3 ? 0.7 : 1.1;
    ctx.stroke();
  }
  const glow = ctx.createLinearGradient(0, -39, 0, 11);
  glow.addColorStop(0, 'rgba(212,255,226,0.83)');
  glow.addColorStop(0.34, 'rgba(94,237,213,0.49)');
  glow.addColorStop(0.8, 'rgba(137,254,213,0.12)');
  glow.addColorStop(1, 'rgba(224,255,209,0.69)');
  ctx.beginPath();
  ctx.moveTo(-radius, 2);
  ctx.bezierCurveTo(-radius + 3, -46 + pulse, radius - 4, -46 + pulse, radius, 2);
  ctx.bezierCurveTo(radius * 0.61, 11, -radius * 0.55, 11, -radius, 2);
  ctx.fillStyle = glow;
  ctx.fill();
  ctx.strokeStyle = 'rgba(211,255,231,0.8)';
  ctx.lineWidth = 0.85;
  ctx.stroke();
  for (let i = -3; i <= 3; i++) {
    curve(ctx, [i * 1.5, -30, i * 5.3, -27, i * 11, -14, i * 10, 5], 'rgba(222,255,226,0.36)', 0.65);
  }
  ctx.restore();
}

export function drawTide(ctx: CanvasRenderingContext2D, frame: MotionFrame) {
  const t = frame.reduced ? 0 : frame.elapsed;
  ctx.save();
  const sea = ctx.createLinearGradient(0, 276, 586, 0);
  sea.addColorStop(0, '#062c40');
  sea.addColorStop(0.58, '#075461');
  sea.addColorStop(1, '#168f8b');
  ctx.fillStyle = sea;
  ctx.fillRect(0, 0, 600, 280);
  // Refracted surface contours recede into the upper right.
  ctx.save();
  ctx.translate(485, -6);
  ctx.rotate(-0.23);
  for (let ring = 0; ring < 23; ring++) {
    ctx.beginPath();
    for (let step = 0; step <= 84; step++) {
      const a = step * tau / 84;
      const r = 17 + ring * 8.4 + 7 * Math.sin(3 * a + ring * 0.19 + t * 0.29) + 3 * Math.cos(5 * a - t * 0.45);
      const x = Math.cos(a) * r * 1.6, y = Math.sin(a) * r * 0.52;
      if (step === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = ring % 4 === 0 ? 'rgba(166,255,224,0.22)' : 'rgba(125,242,219,0.13)';
    ctx.lineWidth = ring % 4 === 0 ? 1.2 : 0.6;
    ctx.stroke();
  }
  ctx.restore();
  // Cross-section of the tidal current, drawn as individual contour lines.
  for (let i = 0; i < 17; i++) {
    ctx.beginPath();
    for (let x = -4; x <= 604; x += 4) {
      const y = 242 + i * 3.7 + Math.sin(x / 86 + t * 0.44 + i * 0.09) * 12 +
        Math.sin(x / 43 - t * 0.26 + i * 0.07) * 3 - 19 * Math.exp(-((x - 470) ** 2) / 7100);
      if (x === -4) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = i === 1 ? '#45bfb6' : 'rgba(136,240,223,0.26)';
    ctx.lineWidth = i === 1 ? 1.7 : 0.8;
    ctx.stroke();
  }
  for (let i = 0; i < 31; i++) {
    const x = noise(i + 15) * 596 + Math.sin(t * 0.37 + i) * 2;
    const y = 282 - period(noise(i + 51) * 290 + t * (2 + noise(i + 12) * 3), 290);
    dot(ctx, x, y, 0.4 + noise(i + 3) * 0.8, 'rgba(194,255,235,0.42)');
  }
  jelly(ctx, 524, 102, 0.98, t);
  jelly(ctx, 467, 65, 0.36, t + 3);
  ctx.textAlign = 'left';
  if (frame.date) {
    const hasTime = Boolean(frame.time);
    ctx.fillStyle = '#b4e9dc';
    ctx.font = hasTime ? '500 19px Consolas, monospace' : '500 44px Consolas, monospace';
    drawFaceDate(ctx, frame.date, 42, hasTime ? 85 : 153, hasTime ? 19 : 44);
    if (frame.weekday) {
      // Japanese year/month/day labels need more room than the numeric format.
      const weekdayX = !hasTime ? 42 : frame.date.includes('年') ? 210 : 178;
      ctx.font = hasTime ? '13px "Yu Gothic UI", sans-serif' : '19px "Yu Gothic UI", sans-serif';
      ctx.fillText(frame.weekday, weekdayX, hasTime ? 84 : 189);
    }
    ctx.fillStyle = '#66d7c7';
    ctx.fillRect(43, 100, 32, 1.5);
  }
  if (frame.time) {
    const positions = [68, 128, 171, 214, 274, 320, 353, 392];
    const showSeconds = frame.time.length === 8;
    const scale = showSeconds ? 1 : 1.16;
    ctx.translate(42, frame.date ? 186 : 174);
    ctx.scale(scale, scale);
    ctx.translate(-42, -186);
    for (let i = 0; i < frame.time.length; i++) {
      const small = i > 4;
      if (frame.time[i] === ':') {
        const y = small ? 162 : 146;
        dot(ctx, positions[i], y, small ? 2.7 : 4, '#9adcd5');
        dot(ctx, positions[i], y + (small ? 14 : 23), small ? 2.7 : 4, '#9adcd5');
      } else {
        waterDigit(ctx, frame, i, positions[i], 186, small ? 39 : 60, small ? 61 : 98);
      }
    }
    if (frame.period) {
      ctx.fillStyle = '#b4e9dc';
      ctx.font = '500 16px Consolas, monospace';
      ctx.fillText(frame.period, showSeconds ? 417 : 311, 186);
    }
  }
  ctx.restore();
}

function leaf(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, angle: number, dark: boolean) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(size, size);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(3, -4, 15, -9, 27, -3);
  ctx.bezierCurveTo(18, 2, 9, 6, 0, 0);
  ctx.fillStyle = dark ? '#70806b' : '#a7ab83';
  ctx.fill();
  curve(ctx, [2, 0, 11, -1, 19, -1, 25, -3], '#505e51', 0.6);
  for (let i = 0; i < 4; i++) {
    const k = 4 + i * 4.2;
    curve(ctx, [k, -0.6, k + 2, -1, k + 3, -3, k + 4, -4.1], 'rgba(67,81,64,0.54)', 0.48);
  }
  ctx.restore();
}

function petal(ctx: CanvasRenderingContext2D, size: number, fill: string | CanvasGradient) {
  ctx.beginPath();
  ctx.moveTo(0, 0.8);
  ctx.bezierCurveTo(-size * 0.31, -size * 0.23, -size * 0.72, -size * 0.86, -size * 0.35, -size);
  ctx.quadraticCurveTo(-size * 0.18, -size * 1.17, 0, -size * 0.93);
  ctx.quadraticCurveTo(size * 0.25, -size * 1.13, size * 0.39, -size * 0.97);
  ctx.bezierCurveTo(size * 0.61, -size * 0.75, size * 0.41, -size * 0.32, 0, 0.8);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = '#bc777b';
  ctx.lineWidth = 0.65;
  ctx.stroke();
}

function blossom(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, rotation: number, t: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation + Math.sin(t * 0.9 + x) * 0.035);
  for (let i = 0; i < 5; i++) {
    ctx.rotate(tau / 5);
    const tint = ctx.createLinearGradient(0, 0, 0, -size);
    tint.addColorStop(0, '#c88588');
    tint.addColorStop(0.36, '#e6abb0');
    tint.addColorStop(1, i % 2 ? '#ffe3da' : '#f7c8c4');
    petal(ctx, size, tint);
    for (let j = -1; j <= 1; j++) {
      curve(ctx, [0, -1, j * size * 0.07, -size * 0.31, j * size * 0.19, -size * 0.56, j * size * 0.24, -size * 0.8], '#cd8b91', 0.4);
    }
  }
  for (let i = 0; i < 11; i++) {
    const a = i * tau / 11 + 0.12;
    const r = size * (0.21 + noise(i) * 0.13);
    const ax = Math.cos(a) * r, ay = Math.sin(a) * r;
    curve(ctx, [0, 0, ax * 0.4, ay * 0.2, ax * 0.5, ay * 0.8, ax, ay], '#915958', 0.52);
    dot(ctx, ax, ay, Math.max(0.55, size * 0.047), '#b77934');
  }
  dot(ctx, 0, 0, size * 0.095, '#b08549');
  ctx.restore();
}

function inkDigit(ctx: CanvasRenderingContext2D, frame: MotionFrame, index: number, x: number, size: number) {
  const current = frame.time[index], prev = frame.prevTime[index];
  const p = frame.reduced ? 1 : Math.min(1, frame.phase / 0.59);
  ctx.save();
  ctx.translate(x, 173);
  ctx.font = `400 ${size}px Georgia, "Yu Mincho", serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#482f39';
  if (current === prev || p === 1) ctx.fillText(current, 0, 0);
  else {
    const frontier = -size * 0.78 + ease(p) * size * 1.67;
    for (const [digit, side, color] of [[prev, 1, '#6e5560'], [current, -1, '#482f39']] as const) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(side * size, -size);
      for (let y = -size; y <= 8; y += 3) {
        ctx.lineTo(frontier + y * 0.16 + 2.9 * Math.sin(y * 0.39 + index) + 1.7 * Math.sin(y * 0.77), y);
      }
      ctx.lineTo(side * size, 8);
      ctx.closePath();
      ctx.clip();
      ctx.fillStyle = color;
      ctx.fillText(digit, 0, 0);
      ctx.restore();
    }
  }
  ctx.restore();
}

const limbs: [CurvePoints, number][] = [
  [[619, 291, 560, 241, 506, 188, 506, 148], 7],
  [[508, 162, 507, 111, 522, 74, 551, 25], 3.3],
  [[515, 103, 493, 88, 477, 71, 460, 41], 2],
  [[535, 63, 553, 57, 569, 42, 586, 28], 1.5],
  [[543, 217, 518, 202, 488, 196, 461, 202], 2.8],
  [[507, 197, 496, 189, 482, 173, 479, 155], 1.2],
  [[538, 213, 557, 194, 564, 176, 568, 148], 2.4],
  [[519, 189, 496, 166, 484, 147, 482, 117], 2.3],
  [[482, 131, 470, 122, 453, 105, 443, 91], 1.3],
  [[579, 250, 597, 231, 599, 217, 604, 197], 2.4],
];

const leaves = [
  [514, 94, 0.94, -1.1],
  [510, 132, 1.1, -0.62],
  [497, 88, 0.83, 3.2],
  [534, 65, 0.86, -1.9],
  [485, 151, 1, 3.4],
  [538, 212, 1.08, 2.88],
  [555, 187, 0.91, -1.61],
  [568, 161, 0.74, -0.65],
  [575, 247, 1.2, 2.1],
  [487, 196, 0.79, 2.87],
  [551, 53, 0.66, -0.49],
  [545, 63, 0.51, -0.14],
];

const flowers = [
  [548, 28, 22, 0.1],
  [581, 28, 13, 0.5],
  [534, 58, 16, 1.1],
  [463, 45, 19, 0.55],
  [479, 70, 11, 0.7],
  [515, 108, 23, 0.7],
  [443, 91, 17, 0.4],
  [481, 117, 23, 1.1],
  [478, 156, 15, 0.3],
  [458, 202, 20, 0.8],
  [486, 194, 12, 0.2],
  [568, 146, 20, 1.2],
  [570, 172, 10, 0.2],
  [598, 216, 16, 0.6],
];

export function drawBotanical(ctx: CanvasRenderingContext2D, frame: MotionFrame) {
  const t = frame.reduced ? 0 : frame.elapsed;
  ctx.save();
  const paper = ctx.createLinearGradient(0, 270, 600, 0);
  paper.addColorStop(0, '#f4e6cf');
  paper.addColorStop(0.47, '#fff5e7');
  paper.addColorStop(1, '#eed2c8');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, 600, 280);
  ctx.lineCap = 'round';
  for (let i = 0; i < 220; i++) {
    const x = noise(i + 411) * 600, y = noise(i + 991) * 280;
    ctx.fillStyle = i % 3 ? 'rgba(123,79,53,0.11)' : 'rgba(255,255,252,0.42)';
    ctx.fillRect(x, y, noise(i) * 3 + 0.6, 0.65);
  }
  // A woodcut-style contour around the branch, with separate bark and print highlights.
  ctx.save();
  ctx.translate(600, 269);
  ctx.rotate(Math.sin(t * 0.7) * 0.009);
  ctx.translate(-600, -269);
  for (const [points, width] of limbs) {
    curve(ctx, points, '#66584b', width);
    ctx.save();
    ctx.translate(-1, -0.8);
    curve(ctx, points, '#a99172', width * 0.34);
    ctx.restore();
  }
  leaves.forEach(([x, y, scale, angle], i) => {
    leaf(ctx, x, y, scale, angle + Math.sin(t + i) * 0.045, i % 2 === 1);
  });
  for (const [x, y, size, rotation] of flowers) blossom(ctx, x, y, size, rotation, t);
  ctx.restore();

  for (let i = 0; i < 6; i++) {
    const fall = period(t * (0.043 + i * 0.002) + i * 0.167, 1);
    const x = 438 + noise(i + 9) * 132 - fall * 132 + Math.sin(fall * tau * 1.2 + i) * 16;
    ctx.save();
    ctx.translate(x, -10 + fall * 295);
    ctx.rotate(fall * tau * 1.2 + i);
    ctx.scale(0.4 + Math.abs(Math.cos(fall * tau + i)) * 0.6, 1);
    petal(ctx, 4.2 + noise(i) * 3, '#eab5b0');
    ctx.restore();
  }
  ctx.textAlign = 'left';
  if (frame.date) {
    ctx.fillStyle = frame.time ? '#8a6664' : '#482f39';
    ctx.font = frame.time ? '19px Georgia, "Yu Mincho", serif' : '44px Georgia, "Yu Mincho", serif';
    drawFaceDate(ctx, frame.date, 40, frame.time ? 82 : 158, frame.time ? 19 : 44);
    ctx.fillStyle = '#8a6664';
    ctx.fillRect(39, frame.time ? 100 : 174, 315, 0.8);
  }
  if (frame.time) {
    const positions = [63, 115, 152, 190, 242, 282, 312, 348];
    const showSeconds = frame.time.length === 8;
    const scale = showSeconds ? 1 : 1.2;
    ctx.save();
    ctx.translate(40, frame.date ? 173 : 166);
    ctx.scale(scale, scale);
    ctx.translate(-40, -173);
    for (let i = 0; i < frame.time.length; i++) {
      inkDigit(ctx, frame, i, positions[i], i > 4 ? 55 : 85);
    }
    if (frame.period) {
      ctx.fillStyle = '#7c575a';
      ctx.font = '17px Georgia, serif';
      ctx.fillText(frame.period, showSeconds ? 373 : 274, 173);
    }
    ctx.restore();
  }
  if (frame.weekday) {
    ctx.fillStyle = '#7c575a';
    ctx.font = '16px "Yu Mincho", "MS Mincho", serif';
    ctx.fillText(frame.weekday, 40, 216);
  } else {
    ctx.translate(-66, 0);
  }
  ctx.strokeStyle = '#b39477';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(106, 210);
  ctx.lineTo(157, 210);
  ctx.stroke();
  // The small seal uses a plum-blossom cut, rather than invented lettering.
  ctx.save();
  ctx.translate(172, 209);
  ctx.rotate(-0.075);
  ctx.fillStyle = '#ad5f58';
  ctx.fillRect(-8, -8, 16, 16);
  for (let i = 0; i < 5; i++) dot(ctx, Math.cos(i * tau / 5) * 3.3, Math.sin(i * tau / 5) * 3.3, 2, '#ffeadb');
  ctx.restore();
  ctx.restore();
}
