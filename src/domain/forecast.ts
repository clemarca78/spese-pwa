import { alreadyInBalance, latestBalance, paidAfterBalance } from './calc';
import { addDays, todayLocal } from './days';
import { buildItems } from './items';
import type { AppData, Cents, Day, ForecastPoint, Item } from './types';
import { formatEuro } from './money';
import { estimateDailyVarie, varieSkipThrough } from './varie';

export interface PlannedItem {
  /** Giorno in cui la voce pesa sulla previsione. */
  day: Day;
  item: Item;
}

/** Voci che muovono il saldo dopo l'ultimo saldo inserito, fino a `horizonDays` giorni. */
export function plannedItems(data: AppData, horizonDays: number): PlannedItem[] {
  const bal = latestBalance(data);
  if (!bal) return [];
  const firstDay = addDays(bal.day, 1);
  const out: PlannedItem[] = [];
  for (const item of buildItems(data, firstDay, addDays(bal.day, horizonDays))) {
    if (item.skipped || alreadyInBalance(item, bal)) continue;
    if (item.paid) {
      // già nel saldo: non pesa di nuovo; pagata dopo il saldo, pesa nel giorno del pagamento (anche in anticipo)
      if (!paidAfterBalance(item, bal)) continue;
      const when = item.paidOn ?? item.day;
      out.push({ day: when < firstDay ? firstDay : when, item });
      continue;
    }
    out.push({ day: item.day, item });
  }
  // stime «solo previsione» (es. bollette): contano solo da domani, mai sul passato
  const tomorrow = addDays(todayLocal(), 1);
  const est = tomorrow > firstDay ? tomorrow : firstDay;
  for (const item of buildItems(data, est, addDays(bal.day, horizonDays), todayLocal(), true)) {
    if (!item.skipped) out.push({ day: item.day, item });
  }
  // voci con scadenza passata ma pagate dopo il saldo: il saldo non le contiene, pesano sul primo giorno futuro
  for (const item of buildItems(data, addDays(bal.day, -366), bal.day)) {
    if (!item.paid || item.skipped || !item.paidOn || !paidAfterBalance(item, bal)) continue;
    out.push({ day: firstDay, item });
  }
  return out;
}

/** Saldo previsto giorno per giorno a partire dall'ultimo saldo inserito. */
export function forecast(data: AppData, horizonDays: number): ForecastPoint[] {
  const bal = latestBalance(data);
  if (!bal) return [];
  const byDay = new Map<Day, Cents>();
  for (const { day, item } of plannedItems(data, horizonDays)) {
    byDay.set(day, (byDay.get(day) ?? 0) + (item.kind === 'income' ? item.amount : -item.amount));
  }
  const varie = data.settings.varieEnabled ? estimateDailyVarie(data) : 0;
  const skip = varieSkipThrough(data);
  const points: ForecastPoint[] = [{ day: bal.day, balance: bal.value }];
  let cur = bal.value;
  for (let i = 1; i <= horizonDays; i++) {
    const day = addDays(bal.day, i);
    cur += (byDay.get(day) ?? 0) - (day > skip ? varie : 0);
    points.push({ day, balance: cur });
  }
  return points;
}

/** Entrate e uscite cumulate dall'ultimo saldo, giorno per giorno (le uscite includono le spese varie stimate). */
export function cumulativeFlows(data: AppData, horizonDays: number): { income: ForecastPoint[]; expense: ForecastPoint[] } {
  const bal = latestBalance(data);
  if (!bal) return { income: [], expense: [] };
  const inc = new Map<Day, Cents>();
  const exp = new Map<Day, Cents>();
  for (const { day, item } of plannedItems(data, horizonDays)) {
    const m = item.kind === 'income' ? inc : exp;
    m.set(day, (m.get(day) ?? 0) + item.amount);
  }
  const varie = data.settings.varieEnabled ? estimateDailyVarie(data) : 0;
  const skip = varieSkipThrough(data);
  const income: ForecastPoint[] = [{ day: bal.day, balance: 0 }];
  const expense: ForecastPoint[] = [{ day: bal.day, balance: 0 }];
  let i = 0;
  let e = 0;
  for (let n = 1; n <= horizonDays; n++) {
    const day = addDays(bal.day, n);
    i += inc.get(day) ?? 0;
    e += (exp.get(day) ?? 0) + (day > skip ? varie : 0);
    income.push({ day, balance: i });
    expense.push({ day, balance: e });
  }
  return { income, expense };
}

export interface MonthFlow {
  /** 'YYYY-MM' */
  month: string;
  income: Cents;
  expense: Cents;
  /** Spese varie stimate (zero se disattivate). */
  varie: Cents;
  items: PlannedItem[];
}

/** Entrate e uscite previste per mese, con le stesse voci del grafico del saldo. */
export function monthlyFlows(data: AppData, horizonDays: number): MonthFlow[] {
  const bal = latestBalance(data);
  if (!bal) return [];
  const varie = data.settings.varieEnabled ? estimateDailyVarie(data) : 0;
  const skip = varieSkipThrough(data);
  const byMonth = new Map<string, MonthFlow>();
  const slot = (month: string) => {
    let m = byMonth.get(month);
    if (!m) byMonth.set(month, (m = { month, income: 0, expense: 0, varie: 0, items: [] }));
    return m;
  };
  for (let i = 1; i <= horizonDays; i++) {
    const day = addDays(bal.day, i);
    slot(day.slice(0, 7)).varie += day > skip ? varie : 0;
  }
  for (const p of plannedItems(data, horizonDays).sort((a, b) => a.day.localeCompare(b.day) || a.item.name.localeCompare(b.item.name))) {
    const m = slot(p.day.slice(0, 7));
    if (p.item.kind === 'income') m.income += p.item.amount;
    else m.expense += p.item.amount;
    m.items.push(p);
  }
  return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export function firstBelow(points: ForecastPoint[], threshold: Cents): ForecastPoint | undefined {
  return points.find((p) => p.balance < threshold);
}

/** Cali giornalieri più grandi (delta negativo), dal più grande. */
export function biggestDrops(points: ForecastPoint[], n: number): { day: Day; delta: Cents }[] {
  const drops: { day: Day; delta: Cents }[] = [];
  for (let i = 1; i < points.length; i++) {
    const delta = points[i].balance - points[i - 1].balance;
    if (delta < 0) drops.push({ day: points[i].day, delta });
  }
  return drops.sort((a, b) => a.delta - b.delta).slice(0, n);
}

export interface ChartMarker {
  day: Day;
  /** Testo breve sul grafico, es. "Rata auto −900". */
  label: string;
  tone: 'in' | 'out';
}

const shortEuro = (c: Cents) => formatEuro(Math.round(c / 100) * 100).replace(/,00/, '').replace(/\s?€/, '');

/**
 * Per il grafico: i giorni con gli eventi più grandi (le entrate maggiori e i cali maggiori, in ordine di importanza)
 * e, per ogni giorno, l'elenco delle voci da mostrare quando si tocca quel giorno.
 */
export function chartMarkers(data: AppData, horizonDays: number, maxIncome = 2, maxExpense = 3): { markers: ChartMarker[]; notes: Record<Day, string> } {
  const perDay = new Map<Day, { income: PlannedItem[]; expense: PlannedItem[] }>();
  for (const p of plannedItems(data, horizonDays)) {
    let d = perDay.get(p.day);
    if (!d) perDay.set(p.day, (d = { income: [], expense: [] }));
    (p.item.kind === 'income' ? d.income : d.expense).push(p);
  }
  const notes: Record<Day, string> = {};
  const incomes: Array<{ day: Day; total: Cents; top: PlannedItem; extra: number }> = [];
  const expenses: Array<{ day: Day; total: Cents; top: PlannedItem; extra: number }> = [];
  for (const [day, d] of perDay) {
    const all = [...d.expense, ...d.income].sort((a, b) => b.item.amount - a.item.amount);
    notes[day] = all.map((p) => `${p.item.name} ${p.item.kind === 'income' ? '+' : '−'}${formatEuro(p.item.amount)}`).join(' · ');
    const pick = (list: PlannedItem[]) => ({ day, total: list.reduce((s, p) => s + p.item.amount, 0), top: [...list].sort((a, b) => b.item.amount - a.item.amount)[0], extra: list.length - 1 });
    if (d.income.length) incomes.push(pick(d.income));
    if (d.expense.length) expenses.push(pick(d.expense));
  }
  const cut = (s: string) => (s.length > 16 ? `${s.slice(0, 15)}…` : s);
  const make = (e: { day: Day; total: Cents; top: PlannedItem; extra: number }, tone: 'in' | 'out'): ChartMarker => ({
    day: e.day,
    tone,
    label: `${cut(e.top.item.name)}${e.extra > 0 ? ` +${e.extra}` : ''} ${tone === 'in' ? '+' : '−'}${shortEuro(e.total)}`,
  });
  const topIn = incomes.sort((a, b) => b.total - a.total).slice(0, maxIncome).map((e) => make(e, 'in'));
  const topOut = expenses.sort((a, b) => b.total - a.total).slice(0, maxExpense).map((e) => make(e, 'out'));
  // in ordine di importo, alternando entrate e uscite così nessuno dei due tipi sparisce se lo spazio è poco
  const markers: ChartMarker[] = [];
  for (let i = 0; i < Math.max(topIn.length, topOut.length); i++) {
    if (topOut[i]) markers.push(topOut[i]);
    if (topIn[i]) markers.push(topIn[i]);
  }
  return { markers, notes };
}
