import type { ClockOptions } from '../../shared/obs-clock';

function twoDigits(value: number) {
  return String(value).padStart(2, '0');
}

export function formatClock(now: Date, options: ClockOptions) {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  const numericDate = `${twoDigits(month)}/${twoDigits(day)}`;
  const dateFormats = { ymd: `${year}/${numericDate}`, md: numericDate, japanese: `${year}年${month}月${day}日` };
  const weekday = options.showWeekday ? `（${'日月火水木金土'[now.getDay()]}）` : '';
  const hours = now.getHours();
  const twelveHour = options.hourFormat === '12';
  const hour = twelveHour ? String(hours % 12 || 12) : twoDigits(hours);
  const seconds = options.showSeconds ? `:${twoDigits(now.getSeconds())}` : '';
  const period = twelveHour ? (hours < 12 ? ' AM' : ' PM') : '';
  return {
    date: dateFormats[options.dateFormat] + weekday,
    time: `${hour}:${twoDigits(now.getMinutes())}${seconds}${period}`,
  };
}
