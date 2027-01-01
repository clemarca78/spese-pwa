import { describe, expect, it } from 'vitest';
import { accountIcon, accountView, accountsSummary, allView, planData } from '../../src/domain/accounts';
import { residual } from '../../src/domain/calc';
import { buildItems } from '../../src/domain/items';
import { type AppData, MAIN_ACCOUNT } from '../../src/domain/types';
import { emptyData, ensureDefaults, parseImport, exportJson } from '../../src/storage/backup';

const TODAY = '2026-11-20';
const T0 = '2026-11-03T08:00:00.000Z';
const T1 = '2026-11-10T08:00:00.000Z';

function twoAccounts(): AppData {
  const d = ensureDefaults(emptyData());
  d.accounts = [
    ...(d.accounts ?? []),
    { id: 'cash', name: 'Contanti', kind: 'contanti', usable: true },
    { id: 'save', name: 'Comunione', kind: 'accantonamento', usable: false },
  ];
  d.balances = [
    { value: 100000, day: '2026-11-03', at: T0 },
    { value: 5000, day: '2026-11-03', at: T0, accountId: 'cash' },
    { value: 200000, day: '2026-11-03', at: T0, accountId: 'save' },
  ];
  return d;
}

describe('conti', () => {
  it('il conto principale c è sempre e non si duplica', () => {
    const d = ensureDefaults(emptyData());
    expect(d.accounts?.map((a) => a.id)).toEqual([MAIN_ACCOUNT]);
    expect(ensureDefaults(d)).toBe(d);
  });

  it('ogni conto vede solo le sue voci e il suo saldo', () => {
    const d = twoAccounts();
    d.oneOffs = [
      { id: 'o1', name: 'spesa', kind: 'expense', amount: 3000, day: '2026-11-05', paid: true, paidOn: '2026-11-05', paidAt: T1 },
      { id: 'o2', name: 'caffè', kind: 'expense', amount: 200, day: '2026-11-06', paid: true, paidOn: '2026-11-06', paidAt: T1, accountId: 'cash' },
    ];
    expect(residual(accountView(d, MAIN_ACCOUNT), TODAY, TODAY)).toBe(97000);
    expect(residual(accountView(d, 'cash'), TODAY, TODAY)).toBe(4800);
    expect(residual(accountView(d, 'save'), TODAY, TODAY)).toBe(200000);
  });

  it('un conto senza saldo non ha residuo', () => {
    const d = twoAccounts();
    d.balances = d.balances.filter((b) => b.accountId !== 'cash');
    expect(residual(accountView(d, 'cash'), TODAY, TODAY)).toBeNull();
  });

  it('un conto eliminato (id sconosciuto) vale come principale', () => {
    const d = twoAccounts();
    d.oneOffs = [{ id: 'o1', name: 'x', kind: 'expense', amount: 1000, day: '2026-11-05', paid: true, paidOn: '2026-11-05', paidAt: T1, accountId: 'sparito' }];
    expect(residual(accountView(d, MAIN_ACCOUNT), TODAY, TODAY)).toBe(99000);
  });

  it('un prelievo sposta i soldi: il corrente cala e i contanti salgono', () => {
    const d = twoAccounts();
    d.transfers = [{ id: 't1', from: MAIN_ACCOUNT, to: 'cash', amount: 20000, day: '2026-11-10', at: T1 }];
    expect(residual(accountView(d, MAIN_ACCOUNT), TODAY, TODAY)).toBe(80000);
    expect(residual(accountView(d, 'cash'), TODAY, TODAY)).toBe(25000);
  });

  it('un trasferimento registrato prima del saldo è già nel saldo e non conta due volte', () => {
    const d = twoAccounts();
    d.transfers = [{ id: 't1', from: MAIN_ACCOUNT, to: 'cash', amount: 20000, day: '2026-11-02', at: '2026-11-02T08:00:00.000Z' }];
    expect(residual(accountView(d, MAIN_ACCOUNT), TODAY, TODAY)).toBe(100000);
  });

  it('nella vista di tutti i conti un trasferimento compare come due voci', () => {
    const d = twoAccounts();
    d.transfers = [{ id: 't1', from: MAIN_ACCOUNT, to: 'cash', amount: 20000, day: '2026-11-10', note: 'benzina', at: T1 }];
    const items = buildItems(allView(d), '2026-11-01', '2026-11-30').filter((i) => i.transferId);
    expect(items.map((i) => [i.name, i.kind])).toEqual([['Trasferimento a Contanti', 'expense'], ['Trasferimento da Conto principale', 'income']]);
    expect(items[0].note).toBe('benzina');
  });

  it('il riepilogo somma solo i conti usabili e segnala quelli senza saldo', () => {
    const d = twoAccounts();
    d.accounts = [...(d.accounts ?? []), { id: 'nuovo2', name: 'Prepagata', kind: 'altro', usable: true }];
    const s = accountsSummary(d, TODAY);
    expect(s.usableResidual).toBe(105000); // principale + contanti, non l'accantonamento
    expect(s.missing.map((a) => a.name)).toEqual(['Prepagata']);
    expect(s.rows).toHaveLength(4);
  });

  it('Usabile usa uno stesso giorno di riferimento per tutti i conti', () => {
    const d = twoAccounts();
    d.rules = [
      { id: 'sal', name: 'Stipendio', kind: 'income', amount: 150000, variable: false, rrule: 'FREQ=MONTHLY;BYMONTHDAY=27', start: '2026-01-01', active: true },
      { id: 'c', name: 'Cena', kind: 'expense', amount: 2000, variable: false, rrule: 'FREQ=MONTHLY;BYMONTHDAY=25', start: '2026-01-01', active: true, accountId: 'cash' },
    ];
    d.settings.salaryRuleId = 'sal';
    const s = accountsSummary(d, TODAY);
    expect(s.upTo).toBe('2026-11-27');
    // la cena di cassa (25/11) è prima dello stipendio (27/11, sul principale): pesa sul totale usabile
    expect(s.usableAvailable).toBe(100000 + 5000 - 2000);
  });

  it('planData con un solo conto restituisce gli stessi dati', () => {
    const d = ensureDefaults(emptyData());
    expect(planData(d, TODAY)).toBe(d);
  });

  it('planData somma i conti usabili in un unico saldo di oggi', () => {
    const d = twoAccounts();
    d.rules = [{ id: 'c', name: 'Cena', kind: 'expense', amount: 2000, variable: false, rrule: 'FREQ=MONTHLY;BYMONTHDAY=25', start: '2026-01-01', active: true, accountId: 'save' }];
    const p = planData(d, TODAY);
    expect(p.balances).toHaveLength(1);
    expect(p.balances[0]).toMatchObject({ value: 105000, day: TODAY });
    expect(p.rules).toHaveLength(0); // la regola è su un conto che non conta
  });

  it('un versamento sull accantonamento è un\'uscita per i conti usabili', () => {
    const d = twoAccounts();
    d.transfers = [{ id: 't1', from: MAIN_ACCOUNT, to: 'save', amount: 30000, day: '2026-12-01', at: T1 }];
    const p = planData(d, TODAY);
    const t = p.oneOffs.filter((o) => o.transferId);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ kind: 'expense', amount: 30000 });
  });

  it('un trasferimento tra due conti usabili non cambia la somma', () => {
    const d = twoAccounts();
    d.transfers = [{ id: 't1', from: MAIN_ACCOUNT, to: 'cash', amount: 30000, day: '2026-12-01', at: T1 }];
    expect(planData(d, TODAY).oneOffs.filter((o) => o.transferId)).toHaveLength(0);
  });
});

describe('conti nel backup', () => {
  it('esporta e reimporta conti, trasferimenti e saldi per conto', () => {
    const d = twoAccounts();
    d.transfers = [{ id: 't1', from: MAIN_ACCOUNT, to: 'cash', amount: 1000, day: '2026-11-10', at: T1 }];
    const back = parseImport(exportJson(d));
    expect(back.accounts).toHaveLength(3);
    expect(back.transfers).toHaveLength(1);
    expect(back.balances.filter((b) => b.accountId === 'cash')).toHaveLength(1);
  });
  it('rifiuta un conto senza tipo valido', () => {
    const d = twoAccounts();
    const bad = JSON.parse(exportJson(d));
    bad.accounts[1].kind = 'boh';
    expect(() => parseImport(JSON.stringify(bad))).toThrow(/conto/);
  });
  it('un backup vecchio, senza conti, si importa e usa solo il principale', () => {
    const d = emptyData();
    expect(ensureDefaults(parseImport(exportJson(d))).accounts).toHaveLength(1);
  });
});

describe('icone dei conti', () => {
  it('senza scelta si usa l icona del tipo, altrimenti quella scelta', () => {
    expect(accountIcon({ id: 'x', name: 'a', kind: 'contanti', usable: true })).toBe('💶');
    expect(accountIcon({ id: 'x', name: 'a', kind: 'contanti', usable: true, icon: '👩' })).toBe('👩');
  });
  it('l icona passa da esporta e importa, e una troppo lunga si rifiuta', () => {
    const d = twoAccounts();
    d.accounts = (d.accounts ?? []).map((a) => (a.id === 'cash' ? { ...a, icon: '👛' } : a));
    expect(parseImport(exportJson(d)).accounts?.find((a) => a.id === 'cash')?.icon).toBe('👛');
    const bad = JSON.parse(exportJson(d));
    bad.accounts[1].icon = 'x'.repeat(40);
    expect(() => parseImport(JSON.stringify(bad))).toThrow(/icona/);
  });
});
