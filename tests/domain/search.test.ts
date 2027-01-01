import { describe, expect, it } from 'vitest';
import { searchItems } from '../../src/domain/search';
import { emptyData } from '../../src/storage/backup';

const TODAY = '2026-11-20';

function base() {
  const d = emptyData();
  d.categories = [{ id: 'c-salute', name: 'Salute' } as never];
  d.balances = [{ value: 100000, day: '2026-11-03', at: '2026-11-03T08:00:00.000Z' }];
  d.oneOffs = [
    { id: 'o1', name: 'Farmacia', kind: 'expense', amount: 1250, day: '2026-11-05', paid: true, note: 'Tachipirina', categoryId: 'c-salute' },
    { id: 'o2', name: 'Spesa Conad', kind: 'expense', amount: 4000, day: '2026-10-12', paid: true },
    { id: 'o3', name: 'Rimborso', kind: 'income', amount: 1000, day: '2026-11-08', paid: true, note: 'farmacia' },
  ];
  return d;
}

describe('searchItems', () => {
  it('senza testo non cerca', () => {
    expect(searchItems(base(), '  ', TODAY).total).toBe(0);
  });
  it('trova per nome senza badare a maiuscole e accenti, anche in altri mesi', () => {
    const r = searchItems(base(), 'FARMACÍA', TODAY);
    expect(r.items.map((i) => i.name)).toEqual(['Rimborso', 'Farmacia']);
    expect(r.expense).toBe(1250);
    expect(r.income).toBe(1000);
  });
  it('trova per descrizione, categoria, importo e data', () => {
    const d = base();
    expect(searchItems(d, 'tachipirina', TODAY).total).toBe(1);
    expect(searchItems(d, 'salute', TODAY).total).toBe(1);
    expect(searchItems(d, '12,50', TODAY).total).toBe(1);
    expect(searchItems(d, '12/10/2026', TODAY).items[0].name).toBe('Spesa Conad');
  });
  it('"senza categoria" trova le voci senza categoria, anche se la categoria non esiste più', () => {
    const d = base();
    d.oneOffs.push({ id: 'o4', name: 'Orfana', kind: 'expense', amount: 700, day: '2026-11-09', paid: true, categoryId: 'sparita' });
    expect(searchItems(d, 'senza categoria', TODAY).items.map((i) => i.name).sort()).toEqual(['Orfana', 'Rimborso', 'Spesa Conad']);
    expect(searchItems(d, 'senza categoria conad', TODAY).total).toBe(1);
  });
  it('tutte le parole devono comparire', () => {
    expect(searchItems(base(), 'farmacia rimborso', TODAY).total).toBe(1);
    expect(searchItems(base(), 'farmacia conad', TODAY).total).toBe(0);
  });
  it('cerca anche nelle occorrenze delle regole e salta le voci saltate', () => {
    const d = base();
    d.rules = [{ id: 'r1', name: 'Palestra', kind: 'expense', amount: 4000, variable: false, rrule: 'FREQ=MONTHLY;BYMONTHDAY=10', start: '2026-09-01', active: true }];
    d.overrides = [{ ruleId: 'r1', day: '2026-10-10', skipped: true }];
    const days = searchItems(d, 'palestra', TODAY).items.map((i) => i.day);
    expect(days).toContain('2026-11-10');
    expect(days).not.toContain('2026-10-10');
  });
});
