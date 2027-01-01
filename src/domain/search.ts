import { addDays, todayLocal } from './days';
import { formatEuro } from './money';
import { buildItems } from './items';
import type { AppData, Day, Item } from './types';

/** Minuscolo e senza accenti, per confrontare "Farmacía" con "farmacia". */
export const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export interface SearchResult {
  items: Item[];
  /** Quante voci corrispondono in tutto (`items` è limitato a `limit`). */
  total: number;
  income: number;
  expense: number;
}

/** Periodo in cui cercare: dalla voce più vecchia a un anno da oggi. */
export function searchRange(d: AppData, today: Day = todayLocal()): { from: Day; to: Day } {
  const days = [
    ...d.oneOffs.map((o) => o.day),
    ...d.rules.map((r) => r.start),
    ...d.balances.map((b) => b.day),
  ].filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));
  const oldest = days.length ? days.reduce((a, b) => (b < a ? b : a)) : addDays(today, -365);
  return { from: oldest, to: addDays(today, 365) };
}

/**
 * Cerca nelle voci (regole e una tantum) per nome, descrizione, categoria, importo o data.
 * Ogni parola scritta deve comparire da qualche parte. Le voci saltate non si contano.
 */
export function searchItems(d: AppData, query: string, today: Day = todayLocal(), limit = 100): SearchResult {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return { items: [], total: 0, income: 0, expense: 0 };
  const cats = new Map((d.categories ?? []).map((c) => [c.id, c.name]));
  const { from, to } = searchRange(d, today);
  const hits = buildItems(d, from, to, today)
    .filter((i) => !i.skipped)
    .filter((i) => {
      const [y, m, dd] = i.day.split('-');
      const hay = fold([
        i.name, i.note ?? '', (i.categoryId && cats.get(i.categoryId)) || 'senza categoria',
        formatEuro(i.amount).replace(/[\s\u00a0\u202f]/g, ' '), String(i.amount / 100).replace('.', ','),
        `${dd}/${m}/${y}`, i.day,
      ].join(' | '));
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => b.day.localeCompare(a.day));
  const sum = (k: Item['kind']) => hits.filter((i) => i.kind === k).reduce((s, i) => s + i.amount, 0);
  return { items: hits.slice(0, limit), total: hits.length, income: sum('income'), expense: sum('expense') };
}
