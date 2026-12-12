import type { ReactionEvent } from '../../shared/listener-reactions';
import { heartScenes } from './heart-scenes';
import { reactionRandom } from './random';

const WIDTH = 736;
const HEIGHT = 414;
const profiles = [
  { scale: .77, top: 87 },
  { scale: .82, top: 92 },
  { scale: .61, top: 105 },
  { scale: .80, top: 92 },
  { scale: .63, top: 130 },
];
const speedBands = [[61, 69], [76, 93], [100, 122], [130, 152], [166, 185]] as const;
// The slowest flight starts immediately; the next band starts within 880 ms.
// With at most 313 px to travel, both end before 5.2 seconds.
export const HEART_DURATION_LIMIT_MS = 5200;

export function makeHeartFlights(event: Pick<ReactionEvent, 'instance' | 'sequence' | 'kind'>) {
  const random = reactionRandom(event);
  const between = (min: number, max: number) => min + random() * (max - min);
  const bands = [...speedBands];
  for (let index = bands.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [bands[index], bands[other]] = [bands[other], bands[index]];
  }
  const cluster = between(145, WIDTH - 145);
  const breeze = between(-44, 44);

  return heartScenes.map((scene, index) => {
    const profile = profiles[index];
    const speedBand = bands[index];
    const [minSpeed, maxSpeed] = speedBand;
    const slowest = speedBand === speedBands[0];
    const fastest = speedBand === speedBands.at(-1);
    // The slow and fast flights can pass each other in the same part of the scene.
    const x = slowest || fastest ? cluster + between(-34, 34) : between(82, WIDTH - 82);
    const bottom = between(328, 378);
    const top = profile.top + between(-22, 24);
    const scale = profile.scale * between(.82, 1.13);
    return {
      scene,
      x,
      endX: Math.max(77, Math.min(WIDTH - 77, x + breeze + between(-72, 72))),
      delay: slowest ? 0 : fastest ? between(330, 860) : between(65, 880),
      duration: 1000 * (bottom - top) / between(minSpeed, maxSpeed),
      bottom,
      top,
      scale,
      sway: between(9, 23),
      phase: between(0, Math.PI * 2),
      bend: between(-.12, .12),
      surge: between(-.038, .038),
    };
  }).sort((a, b) => a.scale - b.scale);
}

type Flight = ReturnType<typeof makeHeartFlights>[number];

/** Return the same normalized anchor for renderers with different viewport sizes. */
export function heartFlightPosition(flight: Flight, progress: number, testAnchor?: { x: number; y: number }) {
  const envelope = Math.sin(Math.PI * progress);
  const swell = Math.sin(2 * Math.PI * progress);
  const rise = progress + flight.bend * envelope + flight.surge * swell;
  const drift = (flight.endX - flight.x) * progress +
    flight.sway * envelope * Math.sin(Math.PI * progress + flight.phase);
  const x = (flight.x + drift) / WIDTH;
  const y = (flight.bottom + (flight.top - flight.bottom) * rise) / HEIGHT;
  if (!testAnchor) return { x, y };
  // Keep the test path centered even when the chosen region touches an edge.
  // Only the travel distance is compressed; the saved art size still applies.
  const halfX = Math.min(.12, testAnchor.x, 1 - testAnchor.x);
  const halfY = Math.min(.15, testAnchor.y, 1 - testAnchor.y);
  return {
    x: testAnchor.x + (x * 2 - 1) * halfX,
    y: testAnchor.y + (y * 2 - 1) * halfY,
  };
}

export function heartArtScale(width: number, height: number) {
  return Math.min(width / WIDTH, height / HEIGHT);
}
