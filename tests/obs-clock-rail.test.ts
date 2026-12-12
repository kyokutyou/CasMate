import { afterEach, expect, it, vi } from 'vitest';
import { defaultClockOptions, type ClockOptions } from '../src/shared/obs-clock';
import { makeMotionFrame } from '../src/renderer/clock/motion/frame';
import { drawRail } from '../src/renderer/clock/motion/mechanisms';

function drawRoute(options: ClockOptions, time: Date, reduced = false) {
  const marks: string[] = [];
  let trainX = NaN;
  const noop = () => {};
  const ctx = {
    beginPath: noop, moveTo: noop, lineTo: noop, arc: noop, stroke: noop, fill: noop, fillRect: noop,
    save: noop, restore: noop, scale: noop, roundRect: noop, createLinearGradient: () => ({ addColorStop: noop }),
    fillText(value: string, _x: number, y: number) { if (y === 235) marks.push(value); },
    translate(x: number, y: number) { if (y === 207) trainX = x; },
  } as CanvasRenderingContext2D;
  drawRail(ctx, makeMotionFrame(time, options, reduced));
  return { marks, trainX };
}

afterEach(() => vi.unstubAllGlobals());

it('発車標の秒目盛りを表示設定に合わせ、日付のみ・秒なしでは列車を独立した周期で走らせる', () => {
  vi.stubGlobal('Path2D', class { moveTo() {} arc() {} });
  const first = new Date(2027, 0, 1, 12, 8, 30);
  const next = new Date(first.getTime() + 60_000);
  const seconds = { ...defaultClockOptions, showSeconds: true };
  expect(drawRoute(seconds, first)).toEqual({ marks: ['00', '15', '30', '45', '60'], trainX: 300 });
  expect(drawRoute(seconds, next)).toEqual(drawRoute(seconds, first));
  for (const options of [defaultClockOptions, { ...seconds, mode: 'date' as const }]) {
    const a = drawRoute(options, first), b = drawRoute(options, next);
    expect(a.marks).toEqual([]);
    expect(b.marks).toEqual([]);
    expect(a.trainX).toBeGreaterThanOrEqual(48);
    expect(b.trainX).toBeLessThanOrEqual(552);
    expect(a.trainX).not.toBe(b.trainX);
    expect(drawRoute(options, first, true)).toEqual(drawRoute(options, next, true));
  }
});
