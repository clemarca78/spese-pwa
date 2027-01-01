import { describe, expect, it } from 'vitest';
import { categoryHabits, cadenceName, periodStats, realItems, recurringSpending, weekdayProfile } from '../../src/domain/habits';
import { emptyData } from '../../src/storage/backup';
import type { OneOff } from '../../src/domain/types';

const TODAY = '2026-11-20'; // venerdì
const oo = (id: string, name: string, day: string, amount: number, extra: Partial<OneOff> = {}): OneOff =>
  ({ id, name, kind: 'expense', amount, day, paid: true, paidOn: day, ...extra });

function sample() {
  const d = emptyData();
  d.oneOffs = [
    oo('a1', 'Farmacia', '2026-09-05', 1000), oo('a2', 'Spesa Conad', '2026-09-20', 4000),
    oo('b1', 'Farmacia', '2026-10-05', 2000), oo('b2', 'Spesa Conad', '2026-10-20', 6000),
    oo('c1', 'Farmacia', '2026-11-05', 3000), oo('c2', 'Spesa Conad', '2026-11-12', 5000),
    oo('f1', 'Futura', '2026-12-01', 9999, { paid: false }),
  ];
  return d;
}

describe('habits', () => {
  it('realItems tiene solo le voci già avvenute', () => {
    const items = realItems(sample(), TODAY, 'expense');
    expect(items).toHaveLength(6);
    expect(items.some((i) => i.name === 'Futura')).toBe(false);
  });
  it('per mese: il mese in corso e il primo (parziale) non entrano nella media', () => {
    const s = periodStats(realItems(sample(), TODAY, 'expense'), { unit: 'months', n: 1 }, 4, TODAY);
    expect(s.periods.map((p) => p.start)).toEqual(['2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01']);
    expect(s.periods.map((p) => p.total)).toEqual([0, 5000, 8000, 8000]);
    // agosto e settembre cominciano prima della prima voce (5/9), novembre è in corso: resta solo ottobre
    expect(s.complete).toBe(1);
    expect(s.average).toBe(8000);
  });
  it('per settimana: finestre di 7 giorni che finiscono oggi', () => {
    const s = periodStats(realItems(sample(), TODAY, 'expense'), { unit: 'days', n: 7 }, 3, TODAY);
    expect(s.periods.map((p) => [p.start, p.end])).toEqual([['2026-10-31', '2026-11-06'], ['2026-11-07', '2026-11-13'], ['2026-11-14', '2026-11-20']]);
    expect(s.periods.map((p) => p.total)).toEqual([3000, 5000, 0]);
  });
  it('per giorno e con N giorni a scelta', () => {
    const items = realItems(sample(), TODAY, 'expense');
    expect(periodStats(items, { unit: 'days', n: 1 }, 3, TODAY).periods).toHaveLength(3);
    expect(periodStats(items, { unit: 'days', n: 10 }, 2, TODAY).periods[0]).toMatchObject({ start: '2026-11-01', end: '2026-11-10' });
  });
  it('per anno c è un solo anno con dati, quindi nessuna media', () => {
    const s = periodStats(realItems(sample(), TODAY, 'expense'), { unit: 'months', n: 12 }, 2, TODAY);
    expect(s.average).toBeNull();
    expect(s.periods[1].open).toBe(true);
  });
  it('per trimestre i mesi si raggruppano a tre', () => {
    const s = periodStats(realItems(sample(), TODAY, 'expense'), { unit: 'months', n: 3 }, 2, TODAY);
    expect(s.periods.map((p) => [p.start, p.end])).toEqual([['2026-06-01', '2026-08-31'], ['2026-09-01', '2026-11-30']]);
  });
  it('categoryHabits: media per periodo e ultimo periodo completo', () => {
    const d = sample();
    d.oneOffs = d.oneOffs.map((o) => (o.name === 'Farmacia' ? { ...o, categoryId: 'salute' } : o));
    const h = categoryHabits(realItems(d, TODAY, 'expense'), { unit: 'months', n: 1 }, 4, TODAY);
    const salute = h.find((x) => x.categoryId === 'salute');
    expect(salute).toMatchObject({ average: 2000, last: 2000 }); // solo ottobre è un mese completo
  });
  it('weekdayProfile conta le spese fatte a mano per giorno della settimana', () => {
    const p = weekdayProfile(sample(), TODAY);
    expect(p.rows).toHaveLength(7);
    expect(p.rows.reduce((s, r) => s + r.total, 0)).toBe(21000);
    // 5/9/2026 è sabato
    expect(p.rows[5].total).toBe(1000);
  });
  it('recurringSpending trova il ritmo e la prossima volta', () => {
    const r = recurringSpending(realItems(sample(), TODAY, 'expense'));
    const f = r.find((x) => x.name === 'Farmacia');
    expect(f).toMatchObject({ count: 3, amount: 2000, total: 6000, cadence: 'ogni mese', last: '2026-11-05' });
    expect(f?.next).toBe('2026-12-06'); // 31 giorni dopo, la mediana tra 30 e 31
  });
  it('una spesa irregolare non è una abitudine', () => {
    const d = emptyData();
    d.oneOffs = [oo('1', 'Caffè', '2026-11-01', 100), oo('2', 'Caffè', '2026-11-03', 100), oo('3', 'Caffè', '2026-11-19', 100)];
    expect(recurringSpending(realItems(d, TODAY, 'expense'))).toHaveLength(0);
  });
  it('cadenceName', () => {
    expect([1, 7, 14, 30, 60, 365].map(cadenceName)).toEqual(['ogni giorno', 'ogni settimana', 'ogni due settimane', 'ogni mese', 'ogni due mesi', 'ogni anno']);
  });
});
