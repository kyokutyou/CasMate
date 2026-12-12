import { useLayoutEffect, useRef } from 'react';
import { motionClockRasterLimit, type ClockAnimation, type ClockDesign, type ClockOptions } from '../../shared/obs-clock';
import { formatClock } from './format-clock';
import { motionClockSize, motionFaceSize } from './measure-clock';
import { drawAstral } from './motion/astral';
import { makeMotionFrame } from './motion/frame';
import { drawFlip, drawRail } from './motion/mechanisms';
import { drawBotanical, drawTide } from './motion/organic';

const painters = { astral: drawAstral, flip: drawFlip, rail: drawRail, tide: drawTide, botanical: drawBotanical };
const frameInterval = 1000 / 30;

export function MotionClock({ design, animation, options, now, active = true }: {
  design: ClockDesign; animation: ClockAnimation; options: ClockOptions; now?: Date; active?: boolean;
}) {
  const clockRef = useRef<HTMLTimeElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sourceVisible = useRef(true);
  const { width, height } = motionClockSize(design.style.fontSize);

  useLayoutEffect(() => {
    const clock = clockRef.current!;
    const canvas = canvasRef.current!;
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const live = active && now === undefined;
    const interval = options.showSeconds && options.mode !== 'date' ? 1000 : 60_000;
    const paint = painters[animation];
    let context: CanvasRenderingContext2D | null = null;
    let frame = 0;
    let timer: number | undefined;
    let lastPaint = 0;
    let lastTick = -1;

    function draw() {
      const instant = now ?? new Date();
      const tick = Math.floor(instant.getTime() / interval);
      if (lastTick !== tick) {
        const { date, time } = formatClock(instant, options);
        clock.dateTime = instant.toISOString();
        clock.setAttribute('aria-label', [options.mode !== 'time' && date, options.mode !== 'date' && time].filter(Boolean).join(' '));
        lastTick = tick;
      }
      if (!context) return;
      const face = makeMotionFrame(instant, options, !live || !!motion?.matches);
      context.save();
      context.setTransform(canvas.width / motionFaceSize.width, 0, 0, canvas.height / motionFaceSize.height, 0, 0);
      context.clearRect(0, 0, motionFaceSize.width, motionFaceSize.height);
      paint(context, face);
      context.restore();
      return face;
    }

    function animate(stamp: number) {
      if (stamp - lastPaint >= frameInterval) {
        lastPaint = stamp - (stamp - lastPaint) % frameInterval;
        drawAndSchedule();
      } else {
        frame = requestAnimationFrame(animate);
      }
    }

    function drawAndSchedule() {
      const face = draw();
      if (!live) return;
      // All split flaps have settled by 700 ms, including the staggered calendar leaves.
      const flapsMoving = face && face.phase < 0.7 && (face.time !== face.prevTime || face.date !== face.prevDate);
      if (motion?.matches || (animation === 'flip' && face && !flapsMoving)) {
        const nextBoundary = (lastTick + 1) * interval;
        timer = window.setTimeout(drawAndSchedule, Math.max(0, Math.min(interval, nextBoundary - Date.now())));
      } else if (face) {
        frame = requestAnimationFrame(animate);
      }
    }

    function stop() {
      if (frame) cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      frame = 0;
    }

    function refresh() {
      stop();
      if (document.hidden || !sourceVisible.current) return;
      // Both OBS zoom and the editor's transformed thumbnail contribute to the actual raster size.
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const density = Math.min(window.devicePixelRatio || 1,
          motionClockRasterLimit.width / rect.width, motionClockRasterLimit.height / rect.height);
        const pixelsX = Math.max(1, Math.round(rect.width * density));
        const pixelsY = Math.max(1, Math.round(rect.height * density));
        if (canvas.width !== pixelsX) canvas.width = pixelsX;
        if (canvas.height !== pixelsY) canvas.height = pixelsY;
        context ??= canvas.getContext('2d');
      } else {
        context = null;
      }
      lastPaint = performance.now();
      drawAndSchedule();
    }

    function changeSourceVisibility(event: Event) {
      sourceVisible.current = (event as CustomEvent<{ visible?: boolean }>).detail?.visible ?? true;
      refresh();
    }
    // A CSS transform changes the on-screen pixels without firing a content-box resize.
    const placement = new MutationObserver(refresh);
    placement.observe(clock, { attributes: true, attributeFilter: ['style'] });
    if (clock.parentElement) placement.observe(clock.parentElement, { attributes: true, attributeFilter: ['style'] });
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(refresh);
    observer?.observe(canvas, { box: 'device-pixel-content-box' });
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('resize', refresh);
    window.addEventListener('obsSourceVisibleChanged', changeSourceVisibility);
    motion?.addEventListener('change', refresh);
    refresh();
    return () => {
      stop();
      placement.disconnect();
      observer?.disconnect();
      motion?.removeEventListener('change', refresh);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('resize', refresh);
      window.removeEventListener('obsSourceVisibleChanged', changeSourceVisibility);
    };
  }, [active, animation, now, options]);

  return <time ref={clockRef} className="obs-clock" style={{ position: 'absolute', display: 'block',
    top: design.style.edge, right: design.style.edge, width, height, overflow: 'hidden' }}>
    <canvas ref={canvasRef} aria-hidden="true" width={1} height={1} style={{ width: '100%', height: '100%', display: 'block' }}/>
  </time>;
}
