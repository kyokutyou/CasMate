// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defaultClockDesign, defaultClockOptions, type ClockDesign } from '../src/shared/obs-clock';
import { ClockDisplay } from '../src/renderer/clock/ClockDisplay';
import { drawAstral } from '../src/renderer/clock/motion/astral';
import { drawFlip } from '../src/renderer/clock/motion/mechanisms';
import { measureClock } from '../src/renderer/clock/measure-clock';

vi.mock('../src/renderer/clock/motion/astral', () => ({ drawAstral: vi.fn() }));
vi.mock('../src/renderer/clock/motion/mechanisms', () => ({ drawFlip: vi.fn(), drawRail: vi.fn() }));

const design: ClockDesign = { ...defaultClockDesign, animation: 'astral' };
const options = { ...defaultClockOptions, showSeconds: true };
const midnight = new Date(2026, 11, 31, 23, 59, 59, 970);
const query = Object.assign(new EventTarget(), { matches: false });
const transform = vi.fn();
let bounds: DOMRect;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(midnight);
  query.matches = false;
  bounds = DOMRect.fromRect({ width: 600, height: 280 });
  vi.stubGlobal('matchMedia', () => query);
  vi.stubGlobal('devicePixelRatio', 1);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockImplementation(() => bounds);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    setTransform: transform, clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(),
  } as CanvasRenderingContext2D);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it.each([false, true])('描画中に年が変わっても次の分まで古い表示を残さない（動きの低減 %s）', reduced => {
  query.matches = reduced;
  const after = new Date(2027, 0, 1, 0, 0, 0, 3);
  vi.mocked(drawFlip).mockImplementationOnce(() => vi.setSystemTime(after));
  const view = render(<ClockDisplay design={{ ...design, animation: 'flip' }} options={defaultClockOptions}/>);
  act(() => vi.advanceTimersByTime(1));
  expect(view.container.querySelector('time')).toHaveAttribute('aria-label', '2027/01/01（金） 00:00');
});

it('プリセットの固定見本と非アクティブな編集面は静止画を描き、タイマーもフレームも予約しない', () => {
  const view = render(<ClockDisplay design={design} options={options} now={midnight}/>);
  const clock = view.container.querySelector('time')!;
  expect(clock.getAttribute('aria-label')).toBe('2026/12/31（木） 23:59:59');
  expect(drawAstral).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ now: midnight, reduced: true }));
  expect(vi.getTimerCount()).toBe(0);
  act(() => vi.advanceTimersByTime(2000));
  expect(drawAstral).toHaveBeenCalledTimes(1);
  view.rerender(<ClockDisplay design={design} options={options} active={false}/>);
  expect(vi.getTimerCount()).toBe(0);
  expect(clock.getAttribute('aria-label')).toBe('2027/01/01（金） 00:00:01');
  view.rerender(<ClockDisplay design={design} options={options}/>);
  act(() => vi.advanceTimersByTime(100));
  expect(drawAstral).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ reduced: false }));
  expect(vi.mocked(drawAstral).mock.calls.length).toBeGreaterThan(3);
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('動きを減らすと秒境界で日付と曜日も更新し、OBSソースの非表示とタブの非表示の両方から復帰する', () => {
  const view = render(<ClockDisplay design={design} options={options}/>);
  const clock = view.container.querySelector('time')!;
  const visible = (value: boolean) => fireEvent(window, new CustomEvent('obsSourceVisibleChanged', { detail: { visible: value } }));
  query.matches = true;
  act(() => query.dispatchEvent(new Event('change')));
  vi.mocked(drawAstral).mockClear();
  act(() => vi.advanceTimersByTime(29));
  expect(drawAstral).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(drawAstral).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({ reduced: true, weekday: '金曜日', time: '00:00:00' }));
  expect(clock.getAttribute('aria-label')).toBe('2027/01/01（金） 00:00:00');
  visible(false);
  expect(vi.getTimerCount()).toBe(0);
  act(() => vi.advanceTimersByTime(4000));
  expect(drawAstral).toHaveBeenCalledTimes(1);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  visible(true);
  expect(vi.getTimerCount()).toBe(0);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  fireEvent(document, new Event('visibilitychange'));
  expect(clock.getAttribute('aria-label')).toBe('2027/01/01（金） 00:00:04');
  query.matches = false;
  act(() => query.dispatchEvent(new Event('change')));
  visible(false);
  expect(vi.getTimerCount()).toBe(0);
  view.unmount();
  visible(true);
  fireEvent(document, new Event('visibilitychange'));
  expect(vi.getTimerCount()).toBe(0);
});

it('既存の4倍ソースや高DPIでも1200×560画素に収め、小さい見本は実際の表示画素数に合わせる', async () => {
  bounds = DOMRect.fromRect({ width: 2400, height: 1120 });
  const view = render(<ClockDisplay design={design} options={options} now={midnight}/>);
  const canvas = view.container.querySelector('canvas')!;
  const clock = view.container.querySelector('time')!;
  expect([canvas.width, canvas.height]).toEqual([1200, 560]);
  expect(transform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0);
  expect(clock.style.width).toBe('600px');
  expect(clock.style.height).toBe('280px');
  const clone = vi.spyOn(clock, 'cloneNode');
  expect(measureClock(clock, design)).toEqual({ size: { width: 600, height: 280, top: 24, right: 24, animated: true }, top: 0, right: 0 });
  expect(clone).not.toHaveBeenCalled();
  expect(Object.keys(measureClock(document.createElement('time'), defaultClockDesign).size).sort()).toEqual(['height', 'right', 'top', 'width']);
  bounds = DOMRect.fromRect({ width: 600, height: 280 });
  vi.stubGlobal('devicePixelRatio', 3);
  fireEvent(window, new Event('resize'));
  expect([canvas.width, canvas.height]).toEqual([1200, 560]);
  bounds = DOMRect.fromRect({ width: 150, height: 70 });
  vi.stubGlobal('devicePixelRatio', 2);
  // Preview fitting changes only the CSS transform of the canvas's surrounding surface.
  await act(async () => { clock.parentElement!.style.transform = 'scale(0.25)'; });
  expect([canvas.width, canvas.height]).toEqual([300, 140]);
  expect(transform).toHaveBeenLastCalledWith(0.5, 0, 0, 0.5, 0, 0);
  expect(vi.getTimerCount()).toBe(0);
});

it('パタパタ時計は秒を隠すと分の境界で札をめくり、めくり終えた状態で次の分まで休む', () => {
  const raf = vi.spyOn(window, 'requestAnimationFrame');
  const flip: ClockDesign = { ...design, animation: 'flip' };
  const view = render(<ClockDisplay design={flip} options={defaultClockOptions}/>);
  expect(raf).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(30));
  expect(drawFlip).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ time: '00:00', prevTime: '23:59' }));
  expect(raf).toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(800));
  const settled = vi.mocked(drawFlip).mock.lastCall![1].phase;
  expect(settled).toBeGreaterThanOrEqual(0.7);
  vi.mocked(drawFlip).mockClear();
  raf.mockClear();
  act(() => vi.advanceTimersByTime(59_199));
  expect(drawFlip).not.toHaveBeenCalled();
  expect(raf).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(drawFlip).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({ time: '00:01' }));
  expect(raf).toHaveBeenCalled();
  // Changing to date-only while a flip is running cancels its pending frames.
  view.rerender(<ClockDisplay design={flip} options={{ ...options, mode: 'date' }}/>);
  raf.mockClear();
  act(() => vi.advanceTimersByTime(60_000));
  expect(raf).not.toHaveBeenCalled();
  // A date-only calendar starts its own flip at local midnight.
  vi.setSystemTime(new Date(2027, 0, 1, 23, 59, 59, 950));
  fireEvent(window, new Event('pageshow'));
  act(() => vi.advanceTimersByTime(50));
  expect(drawFlip).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ date: '2027/01/02', prevDate: '2027/01/01' }));
  expect(raf).toHaveBeenCalled();
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});
