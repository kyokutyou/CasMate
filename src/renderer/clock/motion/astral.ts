import type { MotionFrame } from './frame';
import { drawFaceDate } from './draw-face-date';

const turn = 2 * Math.PI;
const blue = '#779eb9';
const gold = '#d3b986';
const floor = '#0c192e';
const cx = 139;
const cy = 140;
const stars = Array.from({ length: 80 }, (_, i) => ({
  x: ((i * 149 + i * i * 71 + 27) % 597),
  y: ((i * 91 + i * i * 29 + 49) % 277),
  radius: i % 8 === 0 ? 1.05 : .55,
}));

function stroke(
  ctx: CanvasRenderingContext2D, line: (path: CanvasRenderingContext2D) => void, color: string,
  width: number = 1,
) {
  ctx.beginPath();
  line(ctx);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function ring(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string, width: number = 1) {
  stroke(ctx, path => path.arc(x, y, radius, 0, turn), color, width);
}

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, fill: string | CanvasGradient) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, turn);
  ctx.fillStyle = fill;
  ctx.fill();
}

function point(radius: number, angle: number): [number, number] {
  return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius];
}

function ticks(
  ctx: CanvasRenderingContext2D, count: number, radius: number, length: number, color: string,
  offset: number = 0,
) {
  stroke(ctx, path => {
    for (let i = 0; i < count; i++) {
      const angle = i / count * turn + offset;
      path.moveTo(...point(radius, angle));
      path.lineTo(...point(radius - length, angle));
    }
  }, color);
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string) {
  ctx.beginPath();
  for (let n = 0; n < 8; n++) {
    const angle = n / 8 * turn;
    const r = n % 2 ? radius * .19 : radius;
    const px = x + r * Math.cos(angle), py = y + r * Math.sin(angle);
    if (n === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function sphere(
  ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, light: string,
  middle: string, shade: string,
) {
  const skin = ctx.createRadialGradient(x - radius * .4, y - radius * .5, 0, x, y, radius);
  skin.addColorStop(0, light);
  skin.addColorStop(.48, middle);
  skin.addColorStop(1, shade);
  disc(ctx, x, y, radius, skin);
}

function orbit(
  ctx: CanvasRenderingContext2D, orbitX: number, orbitY: number, tilt: number, angle: number,
  radius: number, light: string, middle: string, shade: string,
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tilt);
  stroke(ctx, path => path.ellipse(0, 0, orbitX, orbitY, 0, 0, turn), '#7395a4a8');
  const x = Math.cos(angle) * orbitX, y = Math.sin(angle) * orbitY;
  ctx.translate(x, y);
  ctx.rotate(-tilt);
  ring(ctx, 0, 0, radius + 2, '#dfd4ad62');
  sphere(ctx, 0, 0, radius, light, middle, shade);
  ctx.restore();
}

function dialProgress(frame: MotionFrame) {
  if (!frame.time) return (frame.now.getDate() - 1) / 31;
  if (frame.time.length === 5) return frame.now.getMinutes() / 60;
  return (frame.now.getSeconds() + (frame.reduced ? 0 : frame.phase)) / 60;
}

function dial(ctx: CanvasRenderingContext2D, frame: MotionFrame) {
  const motion = frame.reduced ? 0 : frame.elapsed;
  const discFill = ctx.createRadialGradient(cx - 20, cy - 28, 5, cx, cy, 116);
  discFill.addColorStop(0, '#274661');
  discFill.addColorStop(.65, '#1a304c');
  discFill.addColorStop(1, floor);
  disc(ctx, cx, cy, 113, discFill);
  for (const [radius, color, width] of [[113, '#d3bb89', 1.3], [109, '#7c7569', .8],
    [94, '#d4bb89', 1.1], [88, '#4b6476', .8], [39, '#647982', .7]] as const) {
    ring(ctx, cx, cy, radius, color, width);
  }
  ticks(ctx, 120, 108, 3, '#887f6b');
  ticks(ctx, 60, 108, 6, '#b5a17d');
  ticks(ctx, 12, 108, 10, '#ffe3a6');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '10px Georgia, serif';
  ctx.fillStyle = '#d3bd94';
  ['XII', 'III', 'VI', 'IX'].forEach((label, i) => {
    ctx.fillText(label, ...point(80, (i - 1) * turn / 4));
  });
  // A rotating reticle and the two inclined orbital paths are independent of the readout.
  const plate = motion * .04;
  for (let i = 0; i < 8; i++) {
    const angle = plate + i / 8 * turn;
    stroke(ctx, path => {
      path.moveTo(...point(44, angle)); path.lineTo(...point(70, angle));
    }, '#62839160', .65);
    star(ctx, ...point(70, angle), i % 2 ? 1.7 : 3, '#c7d6d8');
  }
  orbit(ctx, 74, 46, -.68, motion * .42 - .95, 8.2, '#eeffff', '#94d4d9', '#264a62');
  orbit(ctx, 60, 26, .69, 2.55 - motion * .63, 5.8, '#fff4d0', '#d2a86c', '#644955');
  const hand = dialProgress(frame) * turn - Math.PI / 2;
  stroke(ctx, path => {
    path.moveTo(...point(-13, hand)); path.lineTo(...point(90, hand));
  }, '#efcf8b', 1.7);
  const [tipX, tipY] = point(90, hand);
  disc(ctx, tipX, tipY, 2.6, '#ffe7ac');
  const halo = ctx.createRadialGradient(cx, cy, 3, cx, cy, 23);
  halo.addColorStop(0, '#f7c9718a'); halo.addColorStop(1, '#f7c97100');
  disc(ctx, cx, cy, 23, halo);
  ring(ctx, cx, cy, 12.6, gold, .7);
  sphere(ctx, cx, cy, 8.3, '#fffee3', '#f2cf87', '#99734c');
}

function readout(ctx: CanvasRenderingContext2D, frame: MotionFrame) {
  const start = 273;
  const end = 566;
  const hasCaption = Boolean(frame.time && frame.date || frame.weekday);
  ctx.save();
  if (!hasCaption) ctx.translate(0, 12);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#d9c390';
  ctx.font = 'bold 12px "Segoe UI", sans-serif';
  ctx.fillText(frame.time ? 'L O C A L   T I M E' : 'L O C A L   D A T E', start, 91);
  const ruleEnd = frame.period ? end - 35 : end;
  stroke(ctx, path => { path.moveTo(start + 112, 87); path.lineTo(ruleEnd, 87); }, '#8b80644f');
  star(ctx, ruleEnd, 87, 4, gold);
  if (frame.period) {
    ctx.textAlign = 'right';
    ctx.fillText(frame.period, end, 91);
  }
  if (frame.time) {
    const withSeconds = frame.time.length === 8;
    const digitWidth = withSeconds ? 38 : 48;
    ctx.font = `${withSeconds ? 58 : 67}px Georgia, "Times New Roman", serif`;
    ctx.textAlign = 'center';
    let x = withSeconds ? start : (start + end - (4 * digitWidth + 15)) / 2;
    for (const character of frame.time) {
      const isColon = character === ':';
      const width = isColon ? 15 : digitWidth;
      ctx.fillStyle = isColon ? gold : '#fff4da';
      ctx.fillText(character, x + width / 2, 156);
      x += width;
    }
  } else {
    ctx.textAlign = 'left';
    ctx.font = '33px Consolas, "Yu Gothic UI", monospace';
    ctx.fillStyle = '#fff4da';
    drawFaceDate(ctx, frame.date, start, 153, 33);
  }
  const ruleY = 180;
  stroke(ctx, path => { path.moveTo(start, ruleY); path.lineTo(566, ruleY); }, '#72839160');
  stroke(ctx, path => {
    for (let i = 0; i <= 60; i++) {
      const px = start + i * (293 / 60);
      path.moveTo(px, ruleY); path.lineTo(px, ruleY + (i % 5 ? 2 : 5));
    }
  }, '#a4a48c88', .75);
  const meter = start + dialProgress(frame) * (end - start);
  disc(ctx, meter, ruleY, 2.6, '#e0c68e');
  ctx.textAlign = 'left';
  ctx.font = '17px Consolas, monospace';
  ctx.fillStyle = '#f1ddae';
  if (frame.time && frame.date) drawFaceDate(ctx, frame.date, start, 216, 17);
  ctx.textAlign = 'right';
  ctx.font = '14px "Yu Gothic UI", sans-serif';
  ctx.fillStyle = '#b9cdd3';
  if (frame.weekday) ctx.fillText(frame.weekday, end, 216);
  ctx.restore();
}

export function drawAstral(ctx: CanvasRenderingContext2D, frame: MotionFrame) {
  ctx.save();
  const sky = ctx.createLinearGradient(0, 0, 600, 280);
  sky.addColorStop(0, '#263e57'); sky.addColorStop(.49, '#182c46'); sky.addColorStop(1, '#0b192e');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, 600, 280);
  stars.forEach(({ x, y, radius }, i) => {
    if (x > 257 && y > 75 && y < 226) return;
    const glow = frame.reduced ? .6 : .52 + .22 * Math.sin(frame.elapsed * .9 + i);
    ctx.globalAlpha = glow;
    if (i % 9 === 0) star(ctx, x, y, radius * 3.1, '#f4d99b');
    else disc(ctx, x, y, radius, '#cadde7');
  });
  ctx.globalAlpha = 1;
  stroke(ctx, path => {
    path.moveTo(367, 19); path.lineTo(388, 30); path.lineTo(415, 19); path.lineTo(437, 41);
    path.lineTo(477, 37); path.moveTo(437, 41); path.lineTo(446, 57);
  }, '#7e9cb14d', .8);
  [[367,19],[388,30],[415,19],[437,41],[477,37],[446,57]].forEach(([x,y], i) => {
    if (i === 3) star(ctx, x, y, 4.7, '#d5d7be'); else disc(ctx, x, y, 1.4, blue);
  });
  dial(ctx, frame);
  readout(ctx, frame);
  ctx.restore();
}
