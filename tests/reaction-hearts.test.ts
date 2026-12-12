// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactionEvent } from '../src/shared/listener-reactions';
import { HEART_DURATION_LIMIT_MS, heartFlightPosition, makeHeartFlights } from '../src/renderer/reactions/heart-flights';
import { playReactionParticles } from '../src/renderer/reactions/particles';

vi.mock('../src/renderer/reactions/heart-scenes', async importOriginal => {
  const original = await importOriginal<typeof import('../src/renderer/reactions/heart-scenes')>();
  return {heartScenes: original.heartScenes.map(scene => ({...scene, draw: vi.fn()}))};
});

const event: ReactionEvent = {
  instance: 'heart-session', sequence: 12, kind: 'heart', at: 10000, accepting: true,
  frameGeneration: 1, frame: null, counts: {heart: 1, clap: 0, point: 0}, pointingEnabled: true,
};

function surface(width = 1920, height = 1080) {
  const layer = document.createElement('div');
  document.body.append(layer);
  Object.defineProperties(layer, {clientWidth: {value: width}, clientHeight: {value: height}});
  return layer;
}

function canvases(layer: HTMLElement) {
  return [...layer.querySelectorAll<HTMLCanvasElement>('.reaction-heart')];
}

function positions(layer: HTMLElement) {
  return canvases(layer).map(node => [node.getAttribute('aria-label'), node.style.left, node.style.top]);
}

it('assigns five distinct motifs and widely different speeds to reproducible, non-grid paths', () => {
  const first = makeHeartFlights(event);
  expect(first).toEqual(makeHeartFlights({...event}));
  expect(first).not.toEqual(makeHeartFlights({...event, sequence: event.sequence + 1}));
  expect(new Set(first.map(flight => flight.scene.name)).size).toBe(5);
  const speeds = first.map(flight => 1000 * (flight.bottom - flight.top) / flight.duration);
  expect(Math.max(...speeds) / Math.min(...speeds)).toBeGreaterThan(2.4);
  expect(first.some(flight => flight.delay === 0)).toBe(true);
  expect(Math.max(...first.map(flight => flight.delay))).toBeLessThan(880);
  expect(Math.min(...first.map(flight => flight.delay + flight.duration))).toBeGreaterThan(1100);
  for (const flight of first) {
    expect(flight.delay + flight.duration).toBeLessThan(HEART_DURATION_LIMIT_MS);
    const anchors = Array.from({length: 11}, (_, i) => heartFlightPosition(flight, i / 10));
    expect(anchors.every(({y}, i) => i === 0 || y < anchors[i - 1].y)).toBe(true);
  }
  const sameAir = first.filter((_, i) => speeds[i] === Math.min(...speeds) || speeds[i] === Math.max(...speeds));
  expect(Math.abs(sameAir[0].x - sameAir[1].x)).toBeLessThan(68);
});

describe('heart overlay lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(11100);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      setTransform: vi.fn(), clearRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
  });
  afterEach(async () => {
    document.body.replaceChildren();
    await Promise.resolve();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('seeks to the event age and keeps anchors the same across displays and multipliers', () => {
    const obs = surface(), pc = surface(960, 540), large = surface();
    playReactionParticles(obs, event);
    playReactionParticles(pc, event);
    playReactionParticles(large, {...event, sizeScale: 2});
    expect(positions(obs)).toHaveLength(5);
    expect(positions(obs)).toEqual(positions(pc));
    expect(positions(obs)).toEqual(positions(large));
    for (const [index, node] of canvases(obs).entries()) {
      expect(node.hidden).toBe(false);
      expect(parseFloat(canvases(pc)[index].style.width)).toBeCloseTo(parseFloat(node.style.width) / 2);
      expect(parseFloat(canvases(large)[index].style.width)).toBeCloseTo(parseFloat(node.style.width) * 2);
      expect(canvases(large)[index].height).toBeLessThanOrEqual(384);
    }
  });

  it('keeps the private PC test around its anchor without shrinking the art', () => {
    const normal = surface(), test = surface();
    playReactionParticles(normal, {...event, sizeScale: 2});
    playReactionParticles(test, {...event, sizeScale: 2}, {x: .21, y: .34});
    expect(canvases(test)).toHaveLength(5);
    for (const [index, canvas] of canvases(test).entries()) {
      expect(canvas.style.width).toBe(canvases(normal)[index].style.width);
      expect(Math.abs(parseFloat(canvas.style.left) - 21)).toBeLessThan(12);
      expect(Math.abs(parseFloat(canvas.style.top) - 34)).toBeLessThan(15);
    }
  });

  it('keeps the PC test anchors visible even when all flights favor a corner', () => {
    const layer = surface(6400, 3600);
    const corner = {x: .025, y: .025};
    playReactionParticles(layer, {
      ...event, instance: '00000000-0000-4000-8000-0000000005fc', sequence: 0, sizeScale: .25,
    }, corner);
    expect(positions(layer)).toHaveLength(5);
    for (const canvas of canvases(layer)) {
      expect(parseFloat(canvas.style.left)).toBeGreaterThan(0);
      expect(parseFloat(canvas.style.left)).toBeLessThan(5);
      expect(parseFloat(canvas.style.top)).toBeGreaterThan(0);
      expect(parseFloat(canvas.style.top)).toBeLessThan(5);
    }
  });

  it('skips expired subflights on late receipt and releases resources at the original deadline', () => {
    const layer = surface();
    vi.setSystemTime(event.at + 3400);
    playReactionParticles(layer, event);
    expect(layer.childElementCount).toBeGreaterThan(0);
    expect(layer.childElementCount).toBeLessThan(5);
    vi.advanceTimersByTime(HEART_DURATION_LIMIT_MS - 3400);
    expect(layer.childElementCount).toBe(0);
    playReactionParticles(layer, event);
    expect(layer.childElementCount).toBe(0);
  });

  it('bounds pending and visible hearts together and cancels timers after clearing the layer', async () => {
    const layer = surface();
    vi.setSystemTime(event.at);
    for (let i = 0; i < 25; i++) playReactionParticles(layer, {...event, sequence: i});
    expect(canvases(layer)).toHaveLength(100);
    expect(canvases(layer).every(canvas => canvas.hidden)).toBe(true);
    layer.replaceChildren();
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('seeks within the allowed clock skew and renders static art for reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({matches: true}));
    const layer = surface();
    playReactionParticles(layer, {...event, at: 11201});
    expect(layer.childElementCount).toBe(0);
    playReactionParticles(layer, {...event, at: 11200});
    const initial = positions(layer);
    expect(initial).toHaveLength(5);
    expect(canvases(layer).every(canvas => !canvas.hidden)).toBe(true);
    vi.advanceTimersByTime(500);
    expect(positions(layer)).toEqual(initial);
  });
});
