import { describe, expect, it, vi } from 'vitest';
import { buildItems } from '../../src/domain/items';
import { residual } from '../../src/domain/calc';
import { biggestDrops, chartMarkers, cumulativeFlows, firstBelow, forecast, monthlyFlows } from '../../src/domain/forecast';
import type { OneOff } from '../../src/domain/types';
import { emptyTestData } from './fixtures';

const oo = (extra: Partial<OneOff>): OneOff =>
  ({ id: 'o1', name: 'x', kind: 'expense', amount: 50000, day: '2026-11-05', paid: false, ...extra });

function base() {
  const d = emptyTestData();
  d.balances = [{ value: 100000, day: '2026-11-03' }];
  return d;
}

describe('forecast', () => {
  it('applica le uscite giorno per giorno', () => {
    const d = base();
    d.oneOffs = [oo({})];
    expect(forecast(d, 2)).toEqual([
      { day: '2026-11-03', balance: 100000 },
      { day: '2026-11-04', balance: 100000 },
      { day: '2026-11-05', balance: 50000 },
    ]);
  });
  it('somma le entrate; la spunta "pagata" non toglie la voce dalla previsione', () => {
    const d = base();
    d.oneOffs = [oo({ kind: 'income', amount: 200000, day: '2026-11-04' }), oo({ id: 'o2', paid: true })];
    const pts = forecast(d, 2);
    expect(pts.map((p) => p.balance)).toEqual([100000, 300000, 250000]);
  });
  it('una voce con scadenza prima del saldo ma pagata dopo il saldo pesa sul primo giorno', () => {
    const d = base();
    d.oneOffs = [oo({ day: '2026-10-01', amount: 8500, paid: true, paidOn: '2026-11-04' })];
    expect(forecast(d, 1).map((p) => p.balance)).toEqual([100000, 91500]);
  });
  it('sottrae le spese varie se attive', () => {
    const d = base();
    d.settings.varieEnabled = true;
    d.settings.varieDailyDefault = 1000;
    expect(forecast(d, 2).map((p) => p.balance)).toEqual([100000, 99000, 98000]);
  });
  it('usa gli importi per mese delle regole', () => {
    const d = base();
    d.balances = [{ value: 100000, day: '2026-12-01' }];
    d.rules = [{ id: 'l', name: 'Luce', kind: 'expense', amount: 15000, variable: true, rrule: 'FREQ=MONTHLY;BYMONTHDAY=22;BYMONTH=12,2', start: '2026-01-01', active: true, autoDebit: true, monthAmounts: { '12': 30000, '2': 9000 } }];
    const pts = forecast(d, 90);
    expect(pts.find((p) => p.day === '2026-12-21')?.balance).toBe(100000);
    expect(pts.find((p) => p.day === '2026-12-22')?.balance).toBe(100000 - 30000);
    expect(pts.find((p) => p.day === '2027-02-22')?.balance).toBe(100000 - 30000 - 9000);
  });
  it('senza saldo non prevede nulla', () => {
    expect(forecast(emptyTestData(), 30)).toEqual([]);
  });
});

describe('firstBelow / biggestDrops', () => {
  const pts = [
    { day: '2026-11-03', balance: 100000 },
    { day: '2026-11-04', balance: 90000 },
    { day: '2026-11-05', balance: -5000 },
    { day: '2026-11-06', balance: 10000 },
  ];
  it('firstBelow trova il primo giorno sotto soglia', () => {
    expect(firstBelow(pts, 0)?.day).toBe('2026-11-05');
    expect(firstBelow(pts, -10000)).toBeUndefined();
  });
  it('biggestDrops ordina per calo maggiore', () => {
    expect(biggestDrops(pts, 2)).toEqual([
      { day: '2026-11-05', delta: -95000 },
      { day: '2026-11-04', delta: -10000 },
    ]);
  });
});

describe('voci pagate in anticipo', () => {
  it('una voce già pagata e già nel saldo non pesa di nuovo alla scadenza', () => {
    const d = base(); // saldo 03/11
    d.oneOffs = [oo({ kind: 'income', amount: 100000, day: '2026-11-06', paid: true, paidOn: '2026-11-03' })];
    expect(forecast(d, 4).map((p) => p.balance)).toEqual([100000, 100000, 100000, 100000, 100000]);
  });
  it('una voce pagata in anticipo dopo il saldo pesa nel giorno del pagamento, non alla scadenza', () => {
    const d = base();
    d.oneOffs = [oo({ kind: 'income', amount: 100000, day: '2026-11-08', paid: true, paidOn: '2026-11-05', paidAt: '2026-11-05T10:00:00.000Z' })];
    const pts = forecast(d, 6);
    expect(pts.find((p) => p.day === '2026-11-04')?.balance).toBe(100000);
    expect(pts.find((p) => p.day === '2026-11-05')?.balance).toBe(200000);
    expect(pts.find((p) => p.day === '2026-11-08')?.balance).toBe(200000);
  });
});

describe('monthlyFlows', () => {
  it('raggruppa entrate e uscite per mese e torna con il grafico', () => {
    const d = base();
    d.oneOffs = [
      oo({ id: 'a', day: '2026-11-05', amount: 30000 }),
      oo({ id: 'b', kind: 'income', day: '2026-12-10', amount: 80000 }),
      oo({ id: 'c', day: '2026-12-20', amount: 10000 }),
      oo({ id: 'd', day: '2027-01-02', amount: 5000 }),
    ];
    d.settings.varieEnabled = true;
    d.settings.varieDailyDefault = 100;
    const flows = monthlyFlows(d, 60); // 04/11 - 02/01
    expect(flows.map((m) => m.month)).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(flows[0]).toMatchObject({ income: 0, expense: 30000 });
    expect(flows[1]).toMatchObject({ income: 80000, expense: 10000 });
    expect(flows[2]).toMatchObject({ income: 0, expense: 5000 });
    expect(flows[0].items.map((x) => x.item.oneOffId)).toEqual(['a']);
    // le spese varie sono 100 al giorno per i giorni di ogni mese nella finestra
    expect(flows.map((m) => m.varie)).toEqual([27 * 100, 31 * 100, 2 * 100]);
    const last = forecast(d, 60).at(-1)?.balance as number;
    const net = flows.reduce((s, m) => s + m.income - m.expense - m.varie, 0);
    expect(last).toBe(100000 + net);
  });
  it('una voce con scadenza passata ma pagata dopo il saldo conta nel mese del primo giorno', () => {
    const d = base();
    d.oneOffs = [oo({ day: '2026-10-01', amount: 8500, paid: true, paidOn: '2026-11-04' })];
    const flows = monthlyFlows(d, 10);
    expect(flows[0]).toMatchObject({ month: '2026-11', expense: 8500 });
  });
  it('senza saldo è vuoto', () => {
    expect(monthlyFlows(emptyTestData(), 30)).toEqual([]);
  });
});

describe('cumulativeFlows', () => {
  it('entrate e uscite cumulate giorno per giorno, coerenti con il saldo previsto', () => {
    const d = base();
    d.oneOffs = [
      oo({ id: 'a', day: '2026-11-05', amount: 30000 }),
      oo({ id: 'b', kind: 'income', day: '2026-11-07', amount: 80000 }),
    ];
    d.settings.varieEnabled = true;
    d.settings.varieDailyDefault = 100;
    const f = cumulativeFlows(d, 5);
    const bal = forecast(d, 5);
    expect(f.income.map((p) => p.balance)).toEqual([0, 0, 0, 0, 80000, 80000]);
    expect(f.expense.map((p) => p.balance)).toEqual([0, 100, 30200, 30300, 30400, 30500]);
    expect(f.income.map((p) => p.day)).toEqual(bal.map((p) => p.day));
    bal.forEach((p, i) => expect(p.balance).toBe(100000 + f.income[i].balance - f.expense[i].balance));
  });
  it('senza saldo è vuoto', () => {
    expect(cumulativeFlows(emptyTestData(), 10)).toEqual({ income: [], expense: [] });
  });
});

describe('chartMarkers', () => {
  function base() {
    const d = emptyTestData();
    d.balances = [{ value: 100000, day: '2026-11-01' }];
    d.oneOffs = [
      { id: 'a', name: 'Rata auto', kind: 'expense', amount: 90000, day: '2026-11-10', paid: false },
      { id: 'b', name: 'Gas', kind: 'expense', amount: 9500, day: '2026-11-10', paid: false },
      { id: 'c', name: 'Cena', kind: 'expense', amount: 3000, day: '2026-11-15', paid: false },
      { id: 'd', name: 'Stipendio', kind: 'income', amount: 210000, day: '2026-11-27', paid: false },
    ];
    return d;
  }
  it('segna le uscite e le entrate più grandi, accorpando le voci dello stesso giorno', () => {
    const { markers } = chartMarkers(base(), 60);
    expect(markers.map((m) => [m.day, m.tone])).toEqual([['2026-11-10', 'out'], ['2026-11-27', 'in'], ['2026-11-15', 'out']]);
    expect(markers[0].label).toBe('Rata auto +1 −995');
    expect(markers[1].label).toBe('Stipendio +2.100');
  });
  it('per ogni giorno elenca le voci, la più grande per prima', () => {
    const { notes } = chartMarkers(base(), 60);
    expect(notes['2026-11-10'].replace(/[  ]/g, ' ')).toBe('Rata auto −900,00 € · Gas −95,00 €');
  });
  it('rispetta i limiti per entrate e uscite', () => {
    const { markers } = chartMarkers(base(), 60, 0, 1);
    expect(markers).toHaveLength(1);
  });
});

describe('regole solo previsione', () => {
  const T = '2026-11-20';
  const mk = () => {
    const d = emptyTestData();
    d.balances = [{ value: 100000, day: '2026-11-03', at: '2026-11-03T08:00:00.000Z' }];
    d.rules = [
      { id: 'gas', name: 'Gas (stima)', kind: 'expense', amount: 10000, variable: false, rrule: 'FREQ=MONTHLY;BYMONTHDAY=2', start: '2026-01-01', active: true, forecastOnly: true, autoDebit: true },
    ];
    return d;
  };
  it('non compaiono tra le voci di Mese, né toccano il residuo', () => {
    const d = mk();
    expect(buildItems(d, '2026-11-01', '2027-03-31', T)).toHaveLength(0);
    expect(residual(d, T, T)).toBe(100000);
  });
  it('pesano solo sui giorni futuri della previsione', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 20, 12));
    try {
      const pts = forecast(mk(), 70);
      const at = (day: string) => pts.find((p) => p.day === day)?.balance;
      expect(at('2026-11-19')).toBe(100000 - 0); // il 2/11 è passato e il 2/12 non ancora arrivato
      expect(at('2026-12-02')).toBe(90000);
      expect(at('2027-01-03')).toBe(90000); // il 2/1 è sabato: l'addebito passa a lunedì 4/1
      expect(at('2027-01-04')).toBe(80000);
    } finally {
      vi.useRealTimers();
    }
  });
});
