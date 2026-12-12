import type { MotionFrame } from './frame';
import { drawFaceDate } from './draw-face-date';

const twoPi = Math.PI * 2;
const mono = '"Consolas", "Courier New", monospace';
const japanese = '"Yu Gothic UI", "Meiryo", sans-serif';

function rounded(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number,
  color: string | CanvasGradient,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
}

function gradient(
  ctx: CanvasRenderingContext2D, x: number, y: number, x2: number, y2: number,
  stops: [number, string][],
) {
  const gradient = ctx.createLinearGradient(x, y, x2, y2);
  stops.forEach(([at, color]) => gradient.addColorStop(at, color));
  return gradient;
}

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, twoPi);
  ctx.fill();
}

function screw(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  disc(ctx, 0, 0, 3, "#9e9c85");
  disc(ctx, 0, -0.5, 2.25, "#ddd8bf");
  ctx.fillStyle = "#6b6e60";
  ctx.fillRect(-1.7, -0.45, 3.4, 0.9);
  ctx.restore();
}

function flapHalf(
  ctx: CanvasRenderingContext2D, x: number, y: number, digit: string, lower: boolean,
  scale: number, shade: number,
) {
  const w = 62, h = 86, half = h / 2;
  ctx.save();
  ctx.translate(x, y + half);
  ctx.scale(1, Math.max(0.005, scale));
  ctx.beginPath();
  ctx.rect(-1, lower ? 0 : -half, w + 2, half);
  ctx.clip();
  const colors: [number, string][] = lower ? [[0, "#292f2d"], [0.51, "#252b29"], [1, "#424640"]]
    : [[0, "#5a5f56"], [0.11, "#474c44"], [0.95, "#303631"], [1, "#262a26"]];
  rounded(ctx, 0, -half, w, h, 5, gradient(ctx, 0, -half, 0, half, colors));
  ctx.font = '600 78px "Arial Narrow", Arial, sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = lower ? "#e8e1cc" : "#fff7df";
  ctx.fillText(digit, w / 2, 27, 51);
  if (shade > 0) {
    ctx.fillStyle = "rgba(15, 19, 17," + shade + ")";
    ctx.fillRect(0, -half, w, h);
  }
  ctx.restore();
}

function drawFlap(ctx: CanvasRenderingContext2D, x: number, current: string, previous: string, phase: number) {
  const y = 91;
  rounded(ctx, x - 2, y - 2, 66, 94, 7, "#101411");
  rounded(ctx, x, y + 3, 62, 86, 5, "#76766a");
  flapHalf(ctx, x, y, current, false, 1, 0);
  const changing = current !== previous && phase < 1;
  flapHalf(ctx, x, y, changing ? previous : current, true, 1, 0);
  if (changing) {
    const angle = Math.PI * Math.max(0, phase);
    const lower = phase >= 0.5;
    flapHalf(ctx, x, y, lower ? current : previous, lower, Math.abs(Math.cos(angle)), 0.54 * Math.sin(angle));
    const bladeY = y + 43 - Math.cos(angle) * 43;
    ctx.fillStyle = "rgba(255,246,208,0.24)";
    ctx.fillRect(x + 3, bladeY, 56, 1);
  }
  ctx.fillStyle = "#171b17";
  ctx.fillRect(x, y + 42.7, 62, 1.5);
  for (const hinge of [x - 0.5, x + 58.8]) {
    rounded(ctx, hinge, y + 39.8, 3.2, 6.8, 1.2, "#858579");
    ctx.fillStyle = "#c9c6b1";
    ctx.fillRect(hinge + 0.75, y + 40.7, 1, 3);
  }
}

function flapPhase(frame: MotionFrame, index: number, count: number) {
  const stagger = 0.021 * (count - index - 1);
  return frame.reduced ? 1 : Math.min(1, Math.max(0, (frame.phase - stagger) / 0.44));
}

function drawFlapDisplay(ctx: CanvasRenderingContext2D, frame: MotionFrame) {
  if (!frame.time) {
    // A calendar leaf per character keeps the year, month, and day in fixed slots.
    const slotWidth = Math.min(76, 466 / frame.date.length);
    const left = (600 - slotWidth * frame.date.length) / 2;
    ctx.save();
    ctx.translate(left + 2, 0);
    ctx.scale(slotWidth / 67, 1);
    for (let i = 0; i < frame.date.length; i++) {
      drawFlap(ctx, i * 67, frame.date[i], frame.prevDate[i], flapPhase(frame, i, frame.date.length));
    }
    ctx.restore();
    return;
  }
  const digits = frame.time.replaceAll(":", "");
  const previous = frame.prevTime.replaceAll(":", "");
  const withSeconds = digits.length === 6;
  const slots = withSeconds ? [68, 135, 235, 302, 402, 469] : [152, 219, 319, 386];
  slots.forEach((x, i) => {
    drawFlap(ctx, x, digits[i], previous[i], flapPhase(frame, i, slots.length));
  });
  for (const x of withSeconds ? [215, 382] : [299]) {
    for (const y of [123, 147]) {
      disc(ctx, x, y, 3.6, "#151913");
      disc(ctx, x, y, 2.6, "#d5ad72");
    }
  }
}

export function drawFlip(ctx: CanvasRenderingContext2D, frame: MotionFrame) {
  ctx.save();
  ctx.fillStyle = gradient(ctx, 0, 0, 500, 280, [[0, "#9da997"], [0.6, "#bbc0a9"], [1, "#919c8d"]]);
  ctx.fillRect(0, 0, 600, 280);
  // Soft side lighting, felt feet and a moulded, curved Bakelite case.
  ctx.save();
  ctx.shadowColor = "rgba(27,41,34,.41)";
  ctx.shadowBlur = 17;
  ctx.shadowOffsetY = 10;
  rounded(ctx, 39, 54, 522, 166, 27, "#6e7164");
  ctx.restore();
  for (const x of [88, 466]) rounded(ctx, x, 216, 49, 11, 4, "#484e43");
  rounded(ctx, 27, 36, 546, 187, 29, gradient(ctx, 15, 28, 160, 226, [
    [0, "#fff7dc"], [0.12, "#e4d7b6"], [0.62, "#cbbf9f"], [0.91, "#ad9f80"], [1, "#756e5c"]]));
  rounded(ctx, 30, 38, 540, 178, 27, gradient(ctx, 0, 37, 0, 221, [
    [0, "#fff8e2"], [0.12, "#f1e7cd"], [0.72, "#e7dcc0"], [0.95, "#d8cbb0"], [1, "#b8aa8d"]]));

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = "bold 17px " + mono;
  ctx.fillStyle = "#424c42";
  if (frame.time && frame.date) drawFaceDate(ctx, frame.date, 76, 61, 17);
  if (frame.period) ctx.fillText(frame.period, 275, 61);
  ctx.strokeStyle = "#b9af92";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(frame.period ? 309 : frame.time && frame.date ? 267 : 76, 61.5);
  ctx.lineTo(frame.weekday ? 441 : 522, 61.5);
  ctx.stroke();
  ctx.fillStyle = "#58614d";
  ctx.font = "bold 14px " + japanese;
  ctx.textAlign = "right";
  if (frame.weekday) ctx.fillText(frame.weekday, 522, 61);
  rounded(ctx, 51, 78, 498, 117, 12, "#f9f0d8");
  rounded(ctx, 51, 77, 498, 115, 12, gradient(ctx, 0, 77, 0, 193, [
    [0, "#756e59"], [0.07, "#aca087"], [0.96, "#d4c7ac"], [1, "#ebe1c7"]]));
  rounded(ctx, 56, 83, 488, 103, 9, "#242923");
  drawFlapDisplay(ctx, frame);
  for (let i = 0; i < 8; i++) {
    rounded(ctx, 267 + i * 9, 202, 5, 2.5, 1.2, "#c0b395");
  }
  screw(ctx, 50, 60, -0.4); screw(ctx, 550, 60, 0.75);
  screw(ctx, 50, 202, 0.6); screw(ctx, 550, 202, -0.55);
  ctx.restore();
}

const matrix: Record<string, string[]> = {
  0: ["01110","11011","11011","11011","11011","11011","01110"],
  1: ["00100","01100","00100","00100","00100","00100","01110"],
  2: ["01110","11011","00011","00110","01100","11000","11111"],
  3: ["11110","00011","00011","01110","00011","00011","11110"],
  4: ["00011","00111","01111","11011","11111","00011","00011"],
  5: ["11111","11000","11000","11110","00011","00011","11110"],
  6: ["01110","11000","11000","11110","11011","11011","01110"],
  7: ["11111","00011","00110","00110","01100","01100","01100"],
  8: ["01110","11011","11011","01110","11011","11011","01110"],
  9: ["01110","11011","11011","01111","00011","00011","01110"],
  ":": ["0","0","1","0","1","0","0"],
  "/": ["001","001","001","010","100","100","100"],
  "年": ["0100000","0111110","1001000","0111110","0101000","1111111","0001000"],
  "月": ["0111110","0100010","0111110","0100010","0111110","0100010","1000110"],
  "日": ["0111110","0100010","0100010","0111110","0100010","0100010","0111110"]
};
const unlitDigit = Array<string>(7).fill("00000");

function train(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  rounded(ctx, -10, -10, 20, 15, 4, color);
  rounded(ctx, -7, -7, 6, 5, 1, "#172124");
  rounded(ctx, 1, -7, 6, 5, 1, "#172124");
  disc(ctx, -6, 1, 1.3, "#172124");
  disc(ctx, 6, 1, 1.3, "#172124");
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-5, 5); ctx.lineTo(-9, 10); ctx.moveTo(5, 5); ctx.lineTo(9, 10);
  ctx.moveTo(-7, 8); ctx.lineTo(7, 8); ctx.stroke();
  ctx.restore();
}

function stationRoute(ctx: CanvasRenderingContext2D, frame: MotionFrame) {
  const x = 48, y = 218, distance = 504;
  const showSeconds = frame.time.length === 8;
  const travel = showSeconds ? (frame.now.getSeconds() + frame.phase) / 60 : ((frame.elapsed % 47 + 47) % 47) / 47;
  const progress = frame.reduced ? 0.5 : travel;
  const cursor = x + distance * progress;
  ctx.lineWidth = 2;
  ctx.fillStyle = "#324246"; ctx.fillRect(x, y, distance, 2);
  ctx.fillStyle = "#7dbeb0"; ctx.fillRect(x, y, distance * progress, 2);
  for (let i = 0; i <= 12; i++) {
    const station = x + i * distance / 12;
    const major = i % 3 === 0;
    if (major) {
      disc(ctx, station, y + 1, 4.3, station <= cursor ? "#92cdbb" : "#687575");
      disc(ctx, station, y + 1, 1.9, "#172124");
      if (showSeconds) {
        ctx.font = "12px " + mono; ctx.fillStyle = "#a1adaa"; ctx.textAlign = "center";
        ctx.fillText(String(i * 5).padStart(2, "0"), station, y + 17);
      }
    } else {
      ctx.fillStyle = station <= cursor ? "#6c9489" : "#445355";
      ctx.fillRect(station - 0.6, y - 1.2, 1.2, 5);
    }
  }
  train(ctx, cursor, y - 11, 0.7, "#bbdbb6");
}

function railLamps(value: string, previous: string, scanRow: number) {
  const glyphs = Array.from(value, character => matrix[character] ?? unlitDigit);
  const columns = glyphs.reduce((total, glyph) => total + glyph[0].length + 1, -1);
  const pitch = Math.min(value.length === 8 ? 12 : 14, 482 / columns);
  const start = 300 - (columns - 1) * pitch / 2;
  const top = 128 - 3 * pitch;
  const radius = pitch * 0.35;
  const off = new Path2D();
  const on = new Path2D();
  const glints = new Path2D();
  const sweep = new Path2D();
  let column = 0;
  glyphs.forEach((currentGlyph, i) => {
    const oldGlyph = matrix[previous[i]] ?? unlitDigit;
    for (let row = 0; row < 7; row++) {
      const bits = (row <= scanRow ? currentGlyph : oldGlyph)[row];
      const y = top + row * pitch;
      for (let col = 0; col < currentGlyph[0].length; col++) {
        const x = start + (column + col) * pitch;
        const lit = bits[col] === "1";
        const path = lit ? on : off;
        path.moveTo(x + radius, y);
        path.arc(x, y, radius, 0, twoPi);
        if (lit) {
          const shineX = x - 0.15 * radius, shineY = y - 0.26 * radius;
          glints.moveTo(shineX + radius * 0.42, shineY);
          glints.arc(shineX, shineY, radius * 0.42, 0, twoPi);
          if (row === scanRow && oldGlyph !== currentGlyph) {
            sweep.moveTo(x + radius * 0.84, y);
            sweep.arc(x, y, radius * 0.84, 0, twoPi);
          }
        }
      }
    }
    column += currentGlyph[0].length + 1;
  });
  return { off, on, glints, sweep };
}

// The route moves between ticks, but the hundreds of lamp paths only change during a scan.
const railDisplays = new WeakMap<CanvasRenderingContext2D, { key: string, lamps: ReturnType<typeof railLamps> }>();

export function drawRail(ctx: CanvasRenderingContext2D, frame: MotionFrame) {
  ctx.save();
  ctx.fillStyle = gradient(ctx, 0, 0, 590, 280, [[0,"#223134"],[0.5,"#111c20"],[1,"#243135"]]);
  ctx.fillRect(0, 0, 600, 280);
  rounded(ctx, 17, 17, 566, 246, 9, "#0a1011");
  rounded(ctx, 19, 19, 562, 240, 8, "#485250");
  rounded(ctx, 21, 21, 558, 236, 6, "#182325");
  rounded(ctx, 36, 66, 528, 126, 4, "#39403a");
  rounded(ctx, 38, 68, 524, 122, 3, "#101512");
  train(ctx, 53, 45, 0.79, "#ffc163");
  ctx.fillStyle = "#9eaba8"; ctx.fillRect(74, 35, 1, 19);
  ctx.font = "bold 16px " + mono; ctx.textAlign = "left"; ctx.textBaseline = "middle";
  ctx.fillStyle = "#e3e8d7";
  if (frame.time && frame.date) drawFaceDate(ctx, frame.date, 90, 45, 16);
  if (frame.period) ctx.fillText(frame.period, frame.date ? 332 : 90, 45);
  ctx.textAlign = "right"; ctx.font = "600 15px " + japanese;
  ctx.fillStyle = "#bdccbf";
  if (frame.weekday) ctx.fillText(frame.weekday, 551, 45);

  const value = frame.time || frame.date;
  const previous = frame.prevTime || frame.prevDate;
  const scanRow = frame.reduced || value === previous ? 7 : Math.min(7, Math.floor(frame.phase * 20));
  const key = scanRow === 7 ? value : `${value}/${previous}/${scanRow}`;
  let display = railDisplays.get(ctx);
  if (display?.key !== key) {
    display = { key, lamps: railLamps(value, previous, scanRow) };
    railDisplays.set(ctx, display);
  }
  const { off, on, glints, sweep } = display.lamps;
  ctx.fillStyle = "#342e21"; ctx.fill(off);
  ctx.save(); ctx.shadowColor = "#f59326"; ctx.shadowBlur = 6;
  ctx.fillStyle = "#ffae43"; ctx.fill(on); ctx.restore();
  ctx.fillStyle = "#ffcf79"; ctx.fill(glints);
  ctx.fillStyle = "#ffdf97"; ctx.fill(sweep);
  stationRoute(ctx, frame);
  ctx.restore();
}
