import { describe, expect, it } from 'vitest';
import { estimateDailyVarie, registeredBreakdown, varieExcludedCategories, varieInfo, varieSkipThrough } from '../../src/domain/varie';
import { emptyTestData } from './fixtures';

describe('estimateDailyVarie', () => {
  it('stima le spese non tracciate tra due saldi', () => {
    const d = emptyTestData();
    d.balances = [{ value: 200000, day: '2026-11-01' }, { value: 150000, day: '2026-11-11' }];
    d.oneOffs = [{ id: 'o', name: 'x', kind: 'expense', amount: 30000, day: '2026-11-05', paid: false }];
    expect(estimateDailyVarie(d)).toBe(2000);
  });
  it('non è mai negativa', () => {
    const d = emptyTestData();
    d.balances = [{ value: 150000, day: '2026-11-01' }, { value: 260000, day: '2026-11-11' }];
    expect(estimateDailyVarie(d)).toBe(0);
  });
  it('con meno di 2 saldi usa il default', () => {
    const d = emptyTestData();
    d.settings.varieDailyDefault = 4600;
    d.balances = [{ value: 1, day: '2026-11-01' }];
    expect(estimateDailyVarie(d)).toBe(4600);
  });
  it('conta solo le ultime 4 coppie di saldi', () => {
    const d = emptyTestData();
    // coppie 1-2: calo enorme (500000 in 10 giorni), poi 4 coppie da 10000 (11+10+10+10 giorni)
    d.balances = [
      { value: 1000000, day: '2026-01-01' }, { value: 500000, day: '2026-01-11' }, { value: 0, day: '2026-01-21' },
      { value: -10000, day: '2026-02-01' }, { value: -20000, day: '2026-02-11' },
      { value: -30000, day: '2026-02-21' }, { value: -40000, day: '2026-03-03' },
    ];
    expect(estimateDailyVarie(d)).toBe(Math.round(40000 / 41));
  });
});

describe('spese varie dalle spese registrate', () => {
  const TODAY = '2026-11-30';
  function reg() {
    const d = emptyTestData();
    d.settings.varieSource = 'registrate';
    d.balances = [{ value: 100000, day: '2026-09-01' }];
    // 90 giorni di storia: 3 spese da 300 € = 900 € in 90 giorni
    d.oneOffs = [
      { id: 'a', name: 'spesa', kind: 'expense', amount: 30000, day: '2026-09-02', paid: true },
      { id: 'b', name: 'spesa', kind: 'expense', amount: 30000, day: '2026-10-10', paid: true },
      { id: 'c', name: 'spesa', kind: 'expense', amount: 30000, day: '2026-11-20', paid: true },
    ];
    return d;
  }
  it('è la media giornaliera delle uscite registrate', () => {
    const info = varieInfo(reg(), TODAY);
    expect(info.source).toBe('registrate');
    expect(info.count).toBe(3);
    expect(info.days).toBe(90);
    expect(info.perDay).toBe(1000); // 900 € / 90 giorni
  });
  it('ignora entrate, voci non pagate, trasferimenti e spese oltre il limite', () => {
    const d = reg();
    d.oneOffs.push(
      { id: 'i', name: 'stip', kind: 'income', amount: 200000, day: '2026-11-10', paid: true },
      { id: 'u', name: 'futura', kind: 'expense', amount: 50000, day: '2026-11-25', paid: false },
      { id: 'big', name: 'dentista', kind: 'expense', amount: 90000, day: '2026-10-15', paid: true },
    );
    d.settings.varieMaxItem = 50000;
    const info = varieInfo(d, TODAY);
    expect(info.count).toBe(3);
    expect(info.perDay).toBe(1000);
  });
  it('con poca storia divide per almeno 14 giorni', () => {
    const d = emptyTestData();
    d.settings.varieSource = 'registrate';
    d.balances = [{ value: 100000, day: '2026-11-01' }];
    d.oneOffs = [{ id: 'a', name: 'spesa', kind: 'expense', amount: 14000, day: '2026-11-29', paid: true }];
    expect(varieInfo(d, TODAY).perDay).toBe(1000); // 140 € / 14 giorni
  });
  it('senza spese registrate ricade sulla stima dai saldi', () => {
    const d = emptyTestData();
    d.settings.varieSource = 'registrate';
    d.settings.varieDailyDefault = 700;
    d.balances = [{ value: 1, day: '2026-11-01' }];
    expect(varieInfo(d, TODAY)).toMatchObject({ source: 'predefinito', perDay: 700 });
  });
  it('l importo scelto a mano ha la precedenza', () => {
    const d = reg();
    d.settings.varieMonthly = 60000;
    expect(varieInfo(d, TODAY).source).toBe('manuale');
  });
  it('con le spese registrate non si contano le spese varie di oggi e del passato', () => {
    const d = reg();
    expect(varieSkipThrough(d, TODAY)).toBe(TODAY);
    d.settings.varieSource = 'saldi';
    expect(varieSkipThrough(d, TODAY)).toBe('');
  });
});

describe('spese varie dalle registrate: categorie', () => {
  const TODAY = '2026-11-30';
  function conCategorie() {
    const d = emptyTestData();
    d.settings.varieSource = 'registrate';
    d.balances = [{ value: 100000, day: '2026-09-01' }];
    d.rules = [{ id: 'g', name: 'Gas', kind: 'expense', amount: 5000, variable: false, rrule: 'FREQ=MONTHLY;BYMONTHDAY=2', start: '2026-01-01', active: true, categoryId: 'c-bollette' }];
    d.oneOffs = [
      { id: 'a', name: 'Esselunga', kind: 'expense', amount: 30000, day: '2026-09-02', paid: true, categoryId: 'c-cibo' },
      { id: 'b', name: 'Enel', kind: 'expense', amount: 30000, day: '2026-10-10', paid: true, categoryId: 'c-bollette' },
      { id: 'c', name: 'varie', kind: 'expense', amount: 30000, day: '2026-11-20', paid: true },
    ];
    return d;
  }
  it('di base esclude le categorie che hanno già una regola di uscita', () => {
    const d = conCategorie();
    expect(varieExcludedCategories(d)).toEqual(['c-bollette']);
    const info = varieInfo(d, TODAY);
    expect(info.count).toBe(2);
    expect(info.perDay).toBe(667); // 600 € in 90 giorni
  });
  it('la scelta dell utente sostituisce quella automatica', () => {
    const d = conCategorie();
    d.settings.varieExcluded = [];
    expect(varieInfo(d, TODAY).count).toBe(3);
    d.settings.varieExcluded = ['__none', 'c-cibo'];
    expect(varieInfo(d, TODAY).count).toBe(1);
  });
  it('il dettaglio dice quanto pesa ogni categoria al mese e quale è già coperta da regole', () => {
    const rows = registeredBreakdown(conCategorie(), TODAY);
    expect(rows).toHaveLength(3);
    const boll = rows.find((r) => r.categoryId === 'c-bollette')!;
    expect(boll).toMatchObject({ excluded: true, hasRules: true, count: 1, monthly: 10139 }); // 300 € in 90 giorni, riportati a un mese
    expect(rows.find((r) => r.categoryId === 'c-cibo')).toMatchObject({ excluded: false, hasRules: false });
    expect(rows.find((r) => r.categoryId === '__none')).toBeDefined();
  });
});
