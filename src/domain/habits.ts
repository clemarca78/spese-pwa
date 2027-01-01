import { addDays, diffDays, fromUtcDate, toUtcDate } from './days';
import { buildItems } from './items';
import { fold } from './search';
import type { AppData, Cents, Day, Item, Kind } from './types';

/** Ogni `n` giorni (finestre che finiscono oggi) oppure ogni `n` mesi di calendario. */
export type Cadence = { unit: 'days' | 'months'; n: number };

export const CADENCES: Array<{ id: string; label: string; cadence: Cadence; count: number }> = [
  { id: 'giorno', label: 'Giorno', cadence: { unit: 'days', n: 1 }, count: 14 },
  { id: 'settimana', label: 'Settimana', cadence: { unit: 'days', n: 7 }, count: 8 },
  { id: '2settimane', label: '2 settimane', cadence: { unit: 'days', n: 14 }, count: 6 },
  { id: 'mese', label: 'Mese', cadence: { unit: 'months', n: 1 }, count: 6 },
  { id: 'trimestre', label: 'Trimestre', cadence: { unit: 'months', n: 3 }, count: 4 },
  { id: 'anno', label: 'Anno', cadence: { unit: 'months', n: 12 }, count: 3 },
];

export interface Period {
  start: Day;
  end: Day;
  total: Cents;
  /** Periodo ancora in corso (mese o anno di calendario non finito). */
  open: boolean;
  /** Comincia prima della prima voce registrata: il totale è parziale, non entra nella media. */
  partial: boolean;
}

export interface PeriodStats {
  periods: Period[];
  /** Media dei periodi completi (né in corso né parziali); null se non ce ne sono. */
  average: Cents | null;
  /** Quanti periodi completi entrano nella media. */
  complete: number;
}

/** Da quando si tiene traccia: il primo saldo inserito (prima non c'è un quadro completo); senza saldi, la voce più vecchia. */
export function trackingStart(d: AppData): Day | null {
  const days = (d.balances.length ? d.balances.map((b) => b.day) : d.oneOffs.map((o) => o.day)).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));
  return days.length ? days.reduce((a, b) => (b < a ? b : a)) : null;
}

/** Voci davvero avvenute fino a oggi: pagate (anche in automatico), non saltate, senza i giri tra conti. */
export function realItems(d: AppData, today: Day, kind?: Kind): Item[] {
  const days = [...d.oneOffs.map((o) => o.day), ...d.rules.map((r) => r.start)].filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));
  const from = days.length ? days.reduce((a, b) => (b < a ? b : a)) : addDays(today, -365);
  const since = trackingStart(d) ?? from;
  return buildItems(d, from < since ? since : from, today, today).filter((i) => i.paid && !i.skipped && !i.transferId && i.day >= since && i.day <= today && (!kind || i.kind === kind));
}

const monthStart = (d: Day, back: number): Day => {
  const [y, m] = d.split('-').map(Number);
  const idx = y * 12 + (m - 1) - back;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}-01`;
};

/** Totali per periodo, dal più vecchio al più recente. */
export function periodStats(items: Item[], cadence: Cadence, count: number, today: Day, since?: Day | null): PeriodStats {
  const first = since ?? items.reduce<Day | null>((a, i) => (a === null || i.day < a ? i.day : a), null);
  const bounds: Array<{ start: Day; end: Day; open: boolean }> = [];
  for (let k = count - 1; k >= 0; k--) {
    if (cadence.unit === 'days') {
      const end = addDays(today, -k * cadence.n);
      bounds.push({ start: addDays(end, -(cadence.n - 1)), end, open: false });
    } else if (cadence.n === 12) {
      const y = Number(today.slice(0, 4)) - k;
      bounds.push({ start: `${y}-01-01`, end: `${y}-12-31`, open: k === 0 });
    } else {
      // mesi di calendario a gruppi di `n` che finiscono nel mese corrente
      const s = monthStart(today, k * cadence.n + (cadence.n - 1));
      const e = monthStart(today, k * cadence.n);
      const endDay = fromUtcDate(new Date(Date.UTC(Number(e.slice(0, 4)), Number(e.slice(5, 7)), 0)));
      bounds.push({ start: s, end: endDay, open: k === 0 });
    }
  }
  const periods = bounds.map((b): Period => {
    const total = items.filter((i) => i.day >= b.start && i.day <= b.end).reduce((s, i) => s + i.amount, 0);
    return { ...b, total, partial: first === null || b.start < first };
  });
  const done = periods.filter((p) => !p.open && !p.partial);
  return { periods, average: done.length ? Math.round(done.reduce((s, p) => s + p.total, 0) / done.length) : null, complete: done.length };
}

export interface WeekdayStat {
  /** 0 = lunedì … 6 = domenica */
  weekday: number;
  /** Spesa media in quel giorno della settimana. */
  average: Cents;
  total: Cents;
}

/** Spese fatte a mano (non le regole, che cadono in giorni scelti da te) per giorno della settimana. */
export function weekdayProfile(d: AppData, today: Day): { rows: WeekdayStat[]; days: number } {
  const items = realItems(d, today, 'expense').filter((i) => i.oneOffId);
  if (items.length === 0) return { rows: [], days: 0 };
  const first = trackingStart(d) ?? items.reduce((a, i) => (i.day < a ? i.day : a), items[0].day);
  const span = diffDays(first, today) + 1;
  const wd = (day: Day) => (toUtcDate(day).getUTCDay() + 6) % 7;
  const occurrences = Array<number>(7).fill(0);
  for (let i = 0; i < span; i++) occurrences[wd(addDays(first, i))]++;
  const totals = Array<number>(7).fill(0);
  for (const i of items) totals[wd(i.day)] += i.amount;
  return { rows: totals.map((total, weekday) => ({ weekday, total, average: occurrences[weekday] ? Math.round(total / occurrences[weekday]) : 0 })), days: span };
}

export interface CategoryHabit {
  categoryId: string | undefined;
  /** Spesa media per periodo (periodi completi). */
  average: Cents;
  /** Ultimo periodo completo. */
  last: Cents;
  total: Cents;
}

/** Per ogni categoria: quanto spendi in media a periodo e nell'ultimo periodo completo. */
export function categoryHabits(items: Item[], cadence: Cadence, count: number, today: Day, since?: Day | null): CategoryHabit[] {
  const base = periodStats(items, cadence, count, today, since);
  const done = base.periods.filter((p) => !p.open && !p.partial);
  if (done.length === 0) return [];
  const ids = new Set(items.map((i) => i.categoryId));
  const out: CategoryHabit[] = [];
  for (const id of ids) {
    const mine = items.filter((i) => i.categoryId === id);
    const per = done.map((p) => mine.filter((i) => i.day >= p.start && i.day <= p.end).reduce((s, i) => s + i.amount, 0));
    const total = per.reduce((s, x) => s + x, 0);
    if (total > 0) out.push({ categoryId: id, average: Math.round(total / done.length), last: per[per.length - 1], total });
  }
  return out.sort((a, b) => b.average - a.average);
}

export interface Recurring {
  name: string;
  count: number;
  /** Importo tipico (mediano). */
  amount: Cents;
  total: Cents;
  /** Giorni tra una volta e la successiva (mediano). */
  everyDays: number;
  cadence: string;
  last: Day;
  next: Day;
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Come chiamare un ritmo di `n` giorni. */
export function cadenceName(n: number): string {
  if (n <= 1.5) return 'ogni giorno';
  if (n <= 10) return n >= 6 ? 'ogni settimana' : `ogni ${Math.round(n)} giorni`;
  if (n <= 18) return 'ogni due settimane';
  if (n <= 45) return 'ogni mese';
  if (n <= 75) return 'ogni due mesi';
  if (n <= 120) return 'ogni tre mesi';
  if (n <= 240) return 'ogni sei mesi';
  if (n >= 330 && n <= 400) return 'ogni anno';
  return `ogni ${Math.round(n)} giorni`;
}

/**
 * Spese che si ripetono: stesso nome (senza maiuscole, accenti, numeri) almeno 3 volte in giorni diversi.
 * Il ritmo è la mediana dei giorni tra una volta e l'altra; una spesa è "regolare" se i salti non si discostano troppo.
 */
export function recurringSpending(items: Item[], minCount = 3): Recurring[] {
  const groups = new Map<string, Item[]>();
  for (const i of items.filter((x) => x.kind === 'expense')) {
    const key = fold(i.name).replace(/[0-9.,/\-_()]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (key) groups.set(key, [...(groups.get(key) ?? []), i]);
  }
  const out: Recurring[] = [];
  for (const list of groups.values()) {
    const days = [...new Set(list.map((i) => i.day))].sort();
    if (days.length < minCount) continue;
    const gaps = days.slice(1).map((day, k) => diffDays(days[k], day));
    const every = median(gaps);
    const spread = median(gaps.map((g) => Math.abs(g - every)));
    if (every < 1 || spread > Math.max(3, every * 0.4)) continue;
    const last = days[days.length - 1];
    out.push({
      name: list[list.length - 1].name, count: days.length, amount: Math.round(median(list.map((i) => i.amount))),
      total: list.reduce((s, i) => s + i.amount, 0), everyDays: Math.round(every), cadence: cadenceName(every), last, next: addDays(last, Math.round(every)),
    });
  }
  return out.sort((a, b) => b.total - a.total);
}
