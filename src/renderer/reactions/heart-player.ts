import type { ReactionEvent } from '../../shared/listener-reactions';
import { reactionSizeScale } from '../../shared/listener-reactions';
import { reactionEventAge } from './event-age';
import { HEART_DURATION_LIMIT_MS, heartArtScale, heartFlightPosition, makeHeartFlights } from './heart-flights';

// Draw each motif in a tight canvas, so overlapping sets do not each allocate
// a backing store the size of the OBS canvas.
const ART_WIDTH = 256;
const ART_HEIGHT = 280;
const ART_ORIGIN_Y = 180;
const MAX_BACKING_EDGE = 384;

export function playReactionHearts(container: HTMLElement, event: ReactionEvent, testAnchor?: { x: number; y: number }) {
  const receivedAge = reactionEventAge(event.at);
  if (!event.accepting || receivedAge === null || receivedAge >= HEART_DURATION_LIMIT_MS || !container.clientWidth || !container.clientHeight) return;

  const age = receivedAge;
  const started = performance.now();
  const flights = makeHeartFlights(event).filter(flight => flight.delay + flight.duration > age);
  if (!flights.length) return;
  const sizeScale = reactionSizeScale(event.sizeScale);
  while (container.childElementCount + flights.length > 100) container.firstElementChild?.remove();
  const hearts = flights.flatMap(flight => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];
    canvas.className = 'reaction-particle reaction-heart';
    canvas.setAttribute('aria-label', flight.scene.name);
    canvas.style.translate = `-50% -${ART_ORIGIN_Y / ART_HEIGHT * 100}%`;
    canvas.hidden = true;
    container.append(canvas);
    return [{ canvas, ctx, flight, drawnScale: 0, drawnDpr: 0 }];
  });
  if (!hearts.length) return;

  const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  let frame = 0, disposed = false;
  const observer = new MutationObserver(() => {
    if (hearts.every(({canvas}) => canvas.parentElement !== container)) dispose();
  });
  const remaining = Math.max(...hearts.map(({flight}) => flight.delay + flight.duration)) - age;
  const timeout = setTimeout(dispose, remaining);
  observer.observe(container, { childList: true });

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    clearTimeout(timeout);
    observer.disconnect();
    for (const {canvas} of hearts) canvas.remove();
  }

  function draw() {
    if (disposed) return;
    const elapsed = age + Math.max(0, performance.now() - started);
    const surfaceScale = heartArtScale(container.clientWidth, container.clientHeight);
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    let active = false;
    for (const heart of hearts) {
      const {canvas, ctx, flight} = heart;
      if (canvas.parentElement !== container || !canvas.isConnected) continue;
      if (elapsed >= flight.delay + flight.duration) { canvas.remove(); continue; }
      active = true;
      const localProgress = (elapsed - flight.delay) / flight.duration;
      const reduced = motion?.matches;
      canvas.hidden = !surfaceScale || (!reduced && localProgress <= 0);
      if (canvas.hidden) continue;
      const scale = surfaceScale * flight.scale * sizeScale;
      const cssWidth = ART_WIDTH * scale;
      const cssHeight = ART_HEIGHT * scale;
      if (heart.drawnScale !== scale || heart.drawnDpr !== dpr) {
        heart.drawnScale = scale;
        heart.drawnDpr = dpr;
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;
        const backingScale = Math.min(scale * dpr, MAX_BACKING_EDGE / ART_HEIGHT);
        canvas.width = Math.max(1, Math.floor(ART_WIDTH * backingScale));
        canvas.height = Math.max(1, Math.floor(ART_HEIGHT * backingScale));
      }
      const progress = reduced ? .5 : localProgress;
      const { x, y } = heartFlightPosition(flight, progress, testAnchor);
      canvas.style.left = `${x * 100}%`;
      canvas.style.top = `${y * 100}%`;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(canvas.width / ART_WIDTH, 0, 0, canvas.height / ART_HEIGHT, canvas.width / 2, canvas.height * ART_ORIGIN_Y / ART_HEIGHT);
      flight.scene.draw(ctx, reduced ? flight.scene.still : progress * flight.scene.duration);
    }
    if (active) frame = requestAnimationFrame(draw);
    else dispose();
  }
  draw();
}
