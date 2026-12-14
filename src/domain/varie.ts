import { addDays, diffDays, todayLocal } from './days';
import { buildItems } from './items';
import type { AppData, Cents, Day } from './types';

/** Quanti giorni indietro si guardano le spese registrate. */
export const REGISTRATE_WINDOW = 90;
/** Con meno giorni di storia la media non è affidabile: si divide comunque per almeno questi giorni. */
const REGISTRATE_MIN_DAYS = 14;

export interface VarieInfo {
  perDay: Cents;
  source: 'manuale' | 'registrate' | 'saldi' | 'predefinito';
  /** Con "registrate": giorni coperti dalla media e numero di spese contate. */
  days?: number;
  count?: number;
}

export const NO_CATEGORY = '__none';

/** Categorie escluse dalla media: quelle scelte dall'utente, altrimenti quelle che hanno già regole di uscita (rischio di contarle due volte). */
export function varieExcludedCategories(data: AppData): string[] {
  if (data.settings.varieExcluded) return data.settings.varieExcluded;
  return [...new Set(data.rules.filter((r) => r.active && r.kind === 'expense' && r.categoryId).map((r) => r.categoryId as string))];
}

function registeredWindow(data: AppData, today: Day) {
  const from = addDays(today, -(REGISTRATE_WINDOW - 1));
  const max = data.settings.varieMaxItem;
  const list = data.oneOffs.filter((o) => o.kind === 'expense' && o.paid && o.day >= from && o.day <= today && (max === undefined || o.amount <= max));
  if (list.length === 0) return null;
  const first = list.reduce((m, o) => (o.day < m ? o.day : m), list[0].day);
  return { list, days: Math.max(REGISTRATE_MIN_DAYS, diffDays(first, today) + 1) };
}

export interface RegisteredCategory {
  /** NO_CATEGORY = senza categoria */
  categoryId: string;
  /** Media al mese (centesimi) di quello che hai registrato in questa categoria. */
  monthly: Cents;
  count: number;
  excluded: boolean;
  /** La categoria ha regole di uscita: spesso è già coperta dalle regole. */
  hasRules: boolean;
}

/** Cosa compone la media delle spese registrate, categoria per categoria (la più grande per prima). */
export function registeredBreakdown(data: AppData, today: Day = todayLocal()): RegisteredCategory[] {
  const w = registeredWindow(data, today);
  if (!w) return [];
  const excluded = new Set(varieExcludedCategories(data));
  const ruled = new Set(data.rules.filter((r) => r.active && r.kind === 'expense' && r.categoryId).map((r) => r.categoryId as string));
  const map = new Map<string, { total: Cents; count: number }>();
  for (const o of w.list) {
    const k = o.categoryId ?? NO_CATEGORY;
    const t = map.get(k) ?? { total: 0, count: 0 };
    t.total += o.amount;
    t.count += 1;
    map.set(k, t);
  }
  return [...map]
    .map(([categoryId, t]) => ({ categoryId, monthly: Math.round((t.total / w.days) * (365 / 12)), count: t.count, excluded: excluded.has(categoryId), hasRules: ruled.has(categoryId) }))
    .sort((a, b) => b.monthly - a.monthly);
}

/** Media giornaliera delle uscite registrate come voci singole (già pagate) negli ultimi giorni, senza le categorie escluse. */
function fromRegistered(data: AppData, today: Day): VarieInfo | null {
  const w = registeredWindow(data, today);
  if (!w) return null;
  const excluded = new Set(varieExcludedCategories(data));
  const counted = w.list.filter((o) => !excluded.has(o.categoryId ?? NO_CATEGORY));
  const total = counted.reduce((s, o) => s + o.amount, 0);
  return { perDay: Math.round(total / w.days), source: 'registrate', days: w.days, count: counted.length };
}

/** Spese non tracciate (centesimi al giorno) e da dove viene la stima. */
export function varieInfo(data: AppData, today: Day = todayLocal()): VarieInfo {
  if (data.settings.varieMonthly !== undefined) return { perDay: Math.round((data.settings.varieMonthly * 12) / 365), source: 'manuale' };
  if (data.settings.varieSource === 'registrate') {
    const r = fromRegistered(data, today);
    if (r) return r;
  }
  const bal = [...data.balances].sort((a, b) => a.day.localeCompare(b.day));
  if (bal.length < 2) return { perDay: data.settings.varieDailyDefault, source: 'predefinito' };
  let varie = 0;
  let days = 0;
  for (let i = Math.max(1, bal.length - 4); i < bal.length; i++) {
    const [s1, s2] = [bal[i - 1], bal[i]];
    const span = diffDays(s1.day, s2.day);
    if (span <= 0) continue;
    let planned = 0;
    for (const it of buildItems(data, addDays(s1.day, 1), s2.day)) {
      if (it.skipped) continue;
      planned += it.kind === 'income' ? it.amount : -it.amount;
    }
    varie += s1.value + planned - s2.value;
    days += span;
  }
  if (days === 0) return { perDay: data.settings.varieDailyDefault, source: 'predefinito' };
  return { perDay: Math.round(Math.max(0, varie) / days), source: 'saldi' };
}

/** Spese non tracciate (centesimi al giorno): importo mensile scelto a mano, oppure spese registrate, oppure dalle ultime 4 coppie di saldi. */
export function estimateDailyVarie(data: AppData, today: Day = todayLocal()): Cents {
  return varieInfo(data, today).perDay;
}

/**
 * Fino a questo giorno (compreso) le spese varie non si aggiungono alla previsione. Con la fonte "registrate" le spese di oggi e
 * del passato sono già nelle voci: contarle di nuovo le raddoppierebbe. Stringa vuota = si contano tutti i giorni.
 */
export function varieSkipThrough(data: AppData, today: Day = todayLocal()): Day | '' {
  const info = varieInfo(data, today);
  return info.source === 'registrate' ? today : '';
}
