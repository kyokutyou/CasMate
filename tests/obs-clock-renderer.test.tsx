// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { clockPresets, defaultClockDesign, defaultClockOptions, type ClockOptions } from '../src/shared/obs-clock';
import { ClockDisplay } from '../src/renderer/clock/ClockDisplay';
import { formatClock } from '../src/renderer/clock/format-clock';
import { makeMotionFrame } from '../src/renderer/clock/motion/frame';
import { ClockOverlayPage } from '../src/renderer/clock/ClockOverlayPage';
import { ClockSettingsPanel } from '../src/renderer/clock/ClockSettingsPanel';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('PCの現地時刻でうるう日、曜日、12時間の日付境界と3書式を描く', () => {
  const options: ClockOptions = { ...defaultClockOptions, showSeconds: true, hourFormat: '12' };
  const leapDay = new Date(2024, 1, 29, 0, 0, 5);
  expect(formatClock(leapDay, options)).toEqual({ date: '2024/02/29（木）', time: '12:00:05 AM' });
  expect(formatClock(new Date(2024, 1, 29, 12, 15), { ...options, dateFormat: 'md', showWeekday: false, showSeconds: false }))
    .toEqual({ date: '02/29', time: '12:15 PM' });
  expect(formatClock(new Date(2025, 0, 1), { ...defaultClockOptions, dateFormat: 'japanese' }))
    .toEqual({ date: '2025年1月1日（水）', time: '00:00' });
});

it('通常時計の固定見本にはタイマーがなく、片方の表示には空の段を残さない', () => {
  vi.useFakeTimers();
  const now = new Date(2026, 10, 23, 21, 8);
  for (const preset of clockPresets.filter(item => !item.design.animation)) {
    const view = render(<ClockDisplay now={now} options={defaultClockOptions} design={preset.design}/>);
    const clock = view.container.querySelector('time')!;
    expect(clock.children).toHaveLength(2);
    expect(clock.style.flexDirection).toBe(preset.design.layout);
    expect(clock.style.top).toBe('24px');
    expect(clock.style.right).toBe('24px');
    view.rerender(<ClockDisplay now={now} options={{ ...defaultClockOptions, mode: 'date' }} design={preset.design}/>);
    expect(clock.children).toHaveLength(1);
    expect(clock.textContent).toBe('2026/11/23（月）');
    view.rerender(<ClockDisplay now={now} options={{ ...defaultClockOptions, mode: 'time' }} design={preset.design}/>);
    expect(clock.children).toHaveLength(1);
    expect(clock.textContent).toBe('21:08');
    view.unmount();
  }
  expect(vi.getTimerCount()).toBe(0);
});

it('アニメーションの年越し・正午・1桁時刻で、前後の文字と固定された日付欄を用意する', () => {
  const options: ClockOptions = { ...defaultClockOptions, showSeconds: true, hourFormat: '12', dateFormat: 'japanese' };
  const midnight = new Date(2027, 0, 1, 0, 0, 0, 250);
  expect(makeMotionFrame(midnight, options, false)).toMatchObject({
    phase: 0.25, time: '12:00:00', prevTime: '11:59:59', period: 'AM',
    date: '2027年\u20071月\u20071日', prevDate: '2026年12月31日', weekday: '金曜日',
  });
  expect(makeMotionFrame(new Date(2024, 1, 29, 9, 30), { ...options, mode: 'time', showSeconds: false }, true))
    .toMatchObject({ date: '', weekday: '', time: ' 9:30', prevTime: ' 9:29', period: 'AM', reduced: true });
  expect(makeMotionFrame(new Date(2024, 1, 29, 12, 0), { ...options, showWeekday: false }, false))
    .toMatchObject({ time: '12:00:00', period: 'PM', weekday: '' });
  expect(makeMotionFrame(midnight, { ...options, dateFormat: 'md', mode: 'date' }, false))
    .toMatchObject({ date: '01/01', time: '', prevTime: '', period: '' });
});

it('秒・分の境界、OBSシーンの再表示と非表示タブからの復帰で時計を合わせる', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59, 970));
  let hidden = false;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  const options = { ...defaultClockOptions, showSeconds: true };
  const view = render(<ClockDisplay options={options} design={defaultClockDesign}/>);
  expect(view.container.querySelector('.obs-clock-time')?.textContent).toBe('23:59:59');
  act(() => vi.advanceTimersByTime(29));
  expect(view.container.querySelector('.obs-clock-date')?.textContent).toBe('2026/12/31（木）');
  act(() => vi.advanceTimersByTime(1));
  expect(view.container.querySelector('.obs-clock-date')?.textContent).toBe('2027/01/01（金）');
  expect(view.container.querySelector('.obs-clock-time')?.textContent).toBe('00:00:00');
  view.rerender(<ClockDisplay options={defaultClockOptions} design={defaultClockDesign}/>);
  act(() => vi.advanceTimersByTime(60_000));
  expect(view.container.querySelector('.obs-clock-time')?.textContent).toBe('00:01');
  hidden = true;
  fireEvent(document, new Event('visibilitychange'));
  expect(vi.getTimerCount()).toBe(0);
  vi.setSystemTime(new Date(2027, 0, 2, 7, 31));
  hidden = false;
  fireEvent(document, new Event('visibilitychange'));
  expect(view.container.querySelector('.obs-clock-time')?.textContent).toBe('07:31');
  vi.setSystemTime(new Date(2026, 10, 23, 21, 8));
  fireEvent(window, new Event('obsSourceVisibleChanged'));
  expect(view.container.querySelector('.obs-clock-time')?.textContent).toBe('21:08');
  view.rerender(<ClockDisplay options={defaultClockOptions} design={defaultClockDesign} active={false}/>);
  expect(vi.getTimerCount()).toBe(0);
});

it('OBSは初回受信まで透明で、接続切断中は時計を進め、再受信すると書式も外観も反映する', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 23, 21, 8, 59, 950));
  const stream = { onmessage: null as ((event: { data: string }) => void) | null, close: vi.fn() };
  const createStream = vi.fn(function () { return stream; });
  vi.stubGlobal('EventSource', createStream);
  const send = (options: ClockOptions, design = defaultClockDesign) => act(() => stream.onmessage?.({ data: JSON.stringify({ options, design }) }));
  const view = render(<ClockOverlayPage/>);
  expect(createStream).toHaveBeenCalledWith('/api/overlays/clock/events');
  expect(document.documentElement.style.background).toBe('transparent');
  expect(view.container).toBeEmptyDOMElement();
  send(defaultClockOptions);
  expect(view.container.querySelector('.obs-clock-time')?.textContent).toBe('21:08');
  act(() => stream.onmessage?.({ data: 'invalid' }));
  act(() => vi.advanceTimersByTime(50));
  expect(view.container.querySelector('.obs-clock-time')?.textContent).toBe('21:09');
  send({ ...defaultClockOptions, mode: 'time', hourFormat: '12' }, clockPresets[1].design);
  expect(view.container.querySelector('.obs-clock-time')?.textContent).toBe('9:09 PM');
  expect(view.container.querySelector('time')!.style.flexDirection).toBe('row');
  expect(view.container.querySelector('.obs-clock-date')).toBeNull();
  view.unmount();
  expect(stream.close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('管理画面の書式を直ちに保存し、保存中の追加操作・失敗・再試行でも選択を保持する', async () => {
  let finishFirst!: () => void;
  const save = vi.fn()
    .mockImplementationOnce(() => new Promise<void>(resolve => { finishFirst = resolve; }))
    .mockRejectedValueOnce(new Error('書き込みに失敗しました。')).mockResolvedValue(undefined);
  const edit = vi.fn();
  const register = vi.fn();
  render(<ClockSettingsPanel options={defaultClockOptions} onSave={save} onEditDesign={edit} onRegisterSource={register}/>);
  const entry = screen.getByRole('button', { name: 'OBSに追加' });
  fireEvent.change(screen.getByLabelText('表示内容'), { target: { value: 'time' } });
  expect(save).toHaveBeenCalledWith({ ...defaultClockOptions, mode: 'time' });
  entry.focus();
  expect(entry).toHaveAttribute('aria-disabled', 'true');
  expect(entry).toHaveAccessibleDescription(/保存しています/);
  fireEvent.click(entry);
  expect(register).not.toHaveBeenCalled();
  expect(screen.getByLabelText('日付の書式')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('時刻の書式'), { target: { value: '12' } });
  await act(async () => { fireEvent.click(screen.getByRole('switch', { name: '秒を表示' })); });
  expect(save).toHaveBeenCalledTimes(1);
  await act(async () => { finishFirst(); });
  expect(save).toHaveBeenCalledTimes(2);
  expect(screen.getByText('書き込みに失敗しました。')).toBeVisible();
  expect(entry).toHaveFocus();
  expect(entry).toHaveAccessibleDescription(/書き込みに失敗/);
  fireEvent.click(entry);
  expect(register).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '再保存' })); });
  expect(save).toHaveBeenLastCalledWith({ ...defaultClockOptions, mode: 'time', showSeconds: true, hourFormat: '12' });
  expect(screen.getByLabelText('表示内容')).toHaveValue('time');
  expect(screen.getByText('自動保存済み')).toBeVisible();
  expect(entry).not.toHaveAttribute('aria-disabled');
  fireEvent.click(entry);
  expect(register).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ target: { kind: 'overlay', overlay: 'clock' }, entry }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'デザインを編集' })); });
  expect(edit).toHaveBeenCalledOnce();
});
