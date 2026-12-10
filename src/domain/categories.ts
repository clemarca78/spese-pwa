import { buildItems } from './items';
import type { AppData, Cents, Day } from './types';

export interface CategoryTotal {
  /** `undefined` = Senza categoria */
  categoryId: string | undefined;
  income: Cents;
  expense: Cents;
}

/**
 * Totale per categoria nel periodo: tutte le voci previste e registrate (non saltate), pagate o no.
 * Ordinate per uscite decrescenti, poi per entrate.
 */
export function totalsByCategory(data: AppData, from: Day, to: Day): CategoryTotal[] {
  const map = new Map<string | undefined, CategoryTotal>();
  for (const it of buildItems(data, from, to)) {
    if (it.skipped) continue;
    let t = map.get(it.categoryId);
    if (!t) map.set(it.categoryId, (t = { categoryId: it.categoryId, income: 0, expense: 0 }));
    if (it.kind === 'income') t.income += it.amount;
    else t.expense += it.amount;
  }
  return [...map.values()].sort((a, b) => b.expense - a.expense || b.income - a.income);
}

export interface MonthTotal {
  month: string; // 'YYYY-MM'
  total: Cents;
}

const addMonths = (month: string, n: number): string => {
  const [y, m] = month.split('-').map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
};

/**
 * Totale per mese degli ultimi `count` mesi (fino a `endMonth` compreso), di sole entrate o sole uscite.
 * `categoryId`: '' = tutte, '__none' = senza categoria, altrimenti quella categoria. Voci previste e registrate, non saltate.
 */
export function monthlyTotals(data: AppData, endMonth: string, count: number, kind: 'income' | 'expense', categoryId = ''): MonthTotal[] {
  const first = addMonths(endMonth, -(count - 1));
  const rows = new Map<string, Cents>();
  for (let i = 0; i < count; i++) rows.set(addMonths(first, i), 0);
  const from = `${first}-01`;
  const to = `${endMonth}-31`;
  for (const it of buildItems(data, from, to)) {
    if (it.skipped || it.kind !== kind) continue;
    if (categoryId === '__none' ? it.categoryId : categoryId && it.categoryId !== categoryId) continue;
    const m = it.day.slice(0, 7);
    if (rows.has(m)) rows.set(m, (rows.get(m) as number) + it.amount);
  }
  return [...rows].map(([month, total]) => ({ month, total }));
}
