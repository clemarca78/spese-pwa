import { addDays, fromUtcDate, toUtcDate } from './days';
import type { Day } from './types';

/** Pasqua (calendario gregoriano), giorno del mese e mese. */
function easter(year: number): Day {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Feste nazionali italiane: date fisse più il lunedì di Pasqua. */
export function isItalianHoliday(day: Day): boolean {
  const md = day.slice(5);
  if (['01-01', '01-06', '04-25', '05-01', '06-02', '08-15', '11-01', '12-08', '12-25', '12-26'].includes(md)) return true;
  return day === addDays(easter(Number(day.slice(0, 4))), 1);
}

/** Giorno lavorativo per le banche: non sabato, non domenica, non festa nazionale. */
export function isBusinessDay(day: Day): boolean {
  const wd = toUtcDate(day).getUTCDay();
  return wd !== 0 && wd !== 6 && !isItalianHoliday(day);
}

/** Il giorno stesso se è lavorativo, altrimenti il primo giorno lavorativo dopo. */
export function nextBusinessDay(day: Day): Day {
  let d = day;
  while (!isBusinessDay(d)) d = fromUtcDate(new Date(toUtcDate(d).getTime() + 86400000));
  return d;
}
