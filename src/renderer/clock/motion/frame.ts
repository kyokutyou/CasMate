import type { ClockOptions } from '../../../shared/obs-clock';
import { formatClock } from '../format-clock';

type Period = '' | 'AM' | 'PM';
export interface MotionFrame {
  now: Date;
  phase: number;
  elapsed: number;
  reduced: boolean;
  time: string;
  prevTime: string;
  period: Period;
  date: string;
  prevDate: string;
  weekday: string;
}

function faceText(now: Date, options: ClockOptions) {
  const formatted = formatClock(now, { ...options, showWeekday: false });
  const hasDate = options.mode !== 'time';
  const hasTime = options.mode !== 'date';
  const time = formatted.time.split(' ')[0];
  const period: Period = hasTime && options.hourFormat === '12' ? (now.getHours() < 12 ? 'AM' : 'PM') : '';
  // Reserve a digit for single-digit months and days without adding a visible leading zero.
  const date = formatted.date.replace(/([年月])(\d)(?=[月日])/g, '$1\u2007$2');
  return {
    time: hasTime ? time.padStart(options.showSeconds ? 8 : 5) : '', period,
    date: hasDate ? date : '',
    weekday: hasDate && options.showWeekday ? '日月火水木金土'[now.getDay()] + '曜日' : '',
  };
}

export function makeMotionFrame(now: Date, options: ClockOptions, reduced: boolean): MotionFrame {
  const previous = new Date(now.getTime() - 1000);
  const before = faceText(previous, options);
  return {
    now, reduced, phase: now.getMilliseconds() / 1000, elapsed: now.getTime() / 1000,
    ...faceText(now, options), prevTime: before.time, prevDate: before.date,
  };
}
