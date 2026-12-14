import { cleanup, fireEvent, render } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { data } from '../../src/state/store';
import { emptyData } from '../../src/storage/backup';
import { Previsione } from '../../src/ui/Previsione';

afterEach(cleanup);

function setup(balance = 100000, oneOffs: Array<{ amount: number; day: string }> = []) {
  const d = emptyData();
  d.balances = [{ value: balance, day: '2026-11-03' }];
  d.oneOffs = oneOffs.map((o, i) => ({ id: `o${i}`, name: 'spesa', kind: 'expense' as const, amount: o.amount, day: o.day, paid: false }));
  data.value = d;
}

beforeEach(() => setup());

describe('Previsione', () => {
  it('l\'orizzonte cambia il numero di punti (1, 3, 6, 12 mesi)', () => {
    const { container, getByText } = render(<Previsione />);
    const count = () => container.querySelector('svg')?.getAttribute('data-count');
    expect(count()).toBe('91'); // default 3 mesi = 90 giorni + 1
    fireEvent.click(getByText('1 mese'));
    expect(count()).toBe('31');
    fireEvent.click(getByText('6 mesi'));
    expect(count()).toBe('181');
    fireEvent.click(getByText('12 mesi'));
    expect(count()).toBe('366');
  });
  it('all apertura il grafico mostra solo il saldo; entrate e uscite cumulate si possono mostrare', () => {
    const { container, getByLabelText } = render(<Previsione />);
    const lines = () => container.querySelectorAll('[data-testid="series-path"]').length;
    expect(lines()).toBe(1);
    fireEvent.click(getByLabelText('Mostra uscite'));
    expect(lines()).toBe(2);
    fireEvent.click(getByLabelText('Mostra entrate'));
    expect(lines()).toBe(3);
    // ripristina (le preferenze sono condivise tra i test)
    fireEvent.click(getByLabelText('Mostra uscite'));
    fireEvent.click(getByLabelText('Mostra entrate'));
    expect(lines()).toBe(1);
  });
  it('l\'interruttore scrive settings.varieEnabled', () => {
    const { getByLabelText } = render(<Previsione />);
    fireEvent.click(getByLabelText('Spese varie stimate'));
    expect(data.value.settings.varieEnabled).toBe(true);
  });
  it('segnala il primo giorno sotto zero', () => {
    setup(1000, [{ amount: 5000, day: '2026-11-05' }]);
    const { getByText } = render(<Previsione />);
    expect(getByText(/sotto zero il 05\/11\/2026/i)).toBeTruthy();
  });
  it('elenca i giorni con le uscite maggiori', () => {
    setup(100000, [{ amount: 50000, day: '2026-11-05' }]);
    const { getAllByTestId } = render(<Previsione />);
    expect(getAllByTestId('drop-day')[0].textContent).toContain('05/11/2026');
  });
  it('senza saldo chiede di inserirlo', () => {
    data.value = emptyData();
    const { getByText } = render(<Previsione />);
    expect(getByText(/Inserisci il saldo/i)).toBeTruthy();
  });
});

describe('Previsione: entrate e uscite per mese', () => {
  it('mostra i totali di ogni mese e le voci dentro', () => {
    const d = emptyData();
    d.balances = [{ value: 100000, day: '2026-11-03' }];
    d.oneOffs = [
      { id: 'a', name: 'bolletta', kind: 'expense', amount: 30000, day: '2026-11-05', paid: false },
      { id: 'b', name: 'rimborso', kind: 'income', amount: 50000, day: '2026-12-10', paid: false },
    ];
    data.value = d;
    const { getByText, getAllByTestId } = render(<Previsione />);
    expect(getByText('novembre 2026')).toBeTruthy();
    expect(getByText('dicembre 2026')).toBeTruthy();
    const months = getAllByTestId('flow-month');
    expect(months[0].textContent).toContain('300,00');
    expect(months[1].textContent).toContain('500,00');
    expect(getByText('bolletta')).toBeTruthy();
    expect(getByText('rimborso')).toBeTruthy();
  });
});

describe('Previsione: guida alla lettura', () => {
  it('c è una guida che spiega le linee del grafico', () => {
    const { getByText, container } = render(<Previsione />);
    expect(getByText('Come leggere il grafico')).toBeTruthy();
    const guide = container.querySelector('details.guide');
    expect(guide?.textContent).toMatch(/saldo previsto/i);
    expect(guide?.textContent).toMatch(/entrate cumulate/i);
    expect(guide?.textContent).toMatch(/uscite cumulate/i);
    expect(guide?.textContent).toMatch(/sotto zero/i);
  });
  it('le spese varie sono un interruttore con spiegazione', () => {
    const { getByLabelText, container } = render(<Previsione />);
    expect(getByLabelText('Spese varie stimate')).toBeTruthy();
    expect(container.querySelector('.varie-hint')).not.toBeNull();
  });
});

describe('Previsione: valori finali', () => {
  it('le pillole mostrano il valore finale di saldo, entrate e uscite', () => {
    const d = emptyData();
    d.balances = [{ value: 100000, day: '2026-11-03' }];
    d.oneOffs = [
      { id: 'a', name: 'bolletta', kind: 'expense', amount: 30000, day: '2026-11-05', paid: false },
      { id: 'b', name: 'rimborso', kind: 'income', amount: 50000, day: '2026-11-10', paid: false },
    ];
    data.value = d;
    const { container, getByLabelText } = render(<Previsione />);
    fireEvent.click(getByLabelText('Mostra uscite'));
    fireEvent.click(getByLabelText('Mostra entrate'));
    const vals = Array.from(container.querySelectorAll('.legend-item .legend-val')).map((e) => (e.textContent ?? '').replace(/ /g, ' '));
    expect(vals).toEqual(['1.200,00 €', '500,00 €', '300,00 €']);
    expect(container.querySelectorAll('[data-testid="end-label"]')).toHaveLength(3);
    fireEvent.click(getByLabelText('Mostra uscite'));
    fireEvent.click(getByLabelText('Mostra entrate'));
  });
});

describe('Accantonamento', () => {
  it('salva un obiettivo e mostra quanto serve al mese', async () => {
    const { getByLabelText, getByText, findByTestId, getByTestId } = render(<Previsione />);
    expect(getByTestId('max-monthly').textContent).toContain('Mese per mese');
    fireEvent.input(getByLabelText('Nome obiettivo'), { target: { value: 'Comunione' } });
    fireEvent.input(getByLabelText('Importo obiettivo'), { target: { value: '600' } });
    fireEvent.input(getByLabelText('Data obiettivo'), { target: { value: '2027-05-15' } });
    fireEvent.click(getByText('Salva obiettivo'));
    const r = await findByTestId('goal-result');
    expect(data.value.goal).toEqual({ name: 'Comunione', amount: 60000, day: '2027-05-15' });
    expect(r.textContent).toContain('100,00');
    fireEvent.click(getByText('Rimuovi obiettivo'));
    expect(data.value.goal).toBeUndefined();
  });
  it('rifiuta un importo non valido o una data passata', () => {
    const { getByLabelText, getByText, getByRole } = render(<Previsione />);
    fireEvent.input(getByLabelText('Nome obiettivo'), { target: { value: 'X' } });
    fireEvent.click(getByText('Salva obiettivo'));
    expect(getByRole('alert').textContent).toMatch(/importo/i);
    fireEvent.input(getByLabelText('Importo obiettivo'), { target: { value: '50' } });
    fireEvent.input(getByLabelText('Data obiettivo'), { target: { value: '2026-10-01' } });
    fireEvent.click(getByText('Salva obiettivo'));
    expect(getByRole('alert').textContent).toMatch(/dopo il giorno del saldo/i);
    expect(data.value.goal).toBeUndefined();
  });
});

describe('Margine sul conto', () => {
  it('il margine si salva nelle impostazioni', () => {
    const { getByLabelText } = render(<Previsione />);
    fireEvent.input(getByLabelText('Margine sul conto'), { target: { value: '300' } });
    expect(data.value.settings.savingsMargin).toBe(30000);
    fireEvent.input(getByLabelText('Margine sul conto'), { target: { value: '' } });
    expect(data.value.settings.savingsMargin).toBeUndefined();
  });
});

describe('Mesi da cui accantonare', () => {
  it('si toglie e si rimette la spunta di un mese', () => {
    const { getAllByTestId, getByLabelText } = render(<Previsione />);
    expect(getAllByTestId('saving-month').length).toBeGreaterThan(3);
    fireEvent.click(getByLabelText('Accantona da dicembre 2026'));
    expect(data.value.settings.savingsSkipMonths).toEqual(['2026-12']);
    fireEvent.click(getByLabelText('Accantona da dicembre 2026'));
    expect(data.value.settings.savingsSkipMonths).toBeUndefined();
  });
});

describe('Spese varie al mese', () => {
  it('si imposta a mano e si toglie', () => {
    data.value = { ...data.value, settings: { ...data.value.settings, varieEnabled: true } };
    const { getByLabelText, getByTestId } = render(<Previsione />);
    expect(getByTestId('varie-now').textContent).toMatch(/un solo saldo/);
    fireEvent.input(getByLabelText('Spese varie al mese'), { target: { value: '800' } });
    expect(data.value.settings.varieMonthly).toBe(80000);
    fireEvent.input(getByLabelText('Spese varie al mese'), { target: { value: '' } });
    expect(data.value.settings.varieMonthly).toBeUndefined();
  });
});

describe('Fonte delle spese varie', () => {
  it('si sceglie la fonte e il testo dice da dove viene il numero', () => {
    const d = emptyData();
    const day = new Date().toISOString().slice(0, 10);
    d.settings.varieEnabled = true;
    d.balances = [{ value: 100000, day }];
    d.oneOffs = [{ id: 'a', name: 'spesa', kind: 'expense', amount: 30000, day, paid: true }];
    data.value = d;
    const { getByLabelText, getByTestId, queryByLabelText } = render(<Previsione />);
    expect(queryByLabelText('Spesa massima da contare')).toBeNull();
    fireEvent.change(getByLabelText('Fonte delle spese varie'), { target: { value: 'registrate' } });
    expect(data.value.settings.varieSource).toBe('registrate');
    expect(getByTestId('varie-now').textContent).toMatch(/1 spese registrate negli ultimi 14 giorni/);
    expect(getByTestId('varie-now').textContent).toMatch(/651,83/); // 300 € in 14 giorni, riportati a un mese
    fireEvent.input(getByLabelText('Spesa massima da contare'), { target: { value: '100' } });
    expect(data.value.settings.varieMaxItem).toBe(10000);
    expect(getByTestId('varie-now').textContent).not.toMatch(/registrate/); // la spesa da 300 € supera il limite: ricade sui saldi
  });
});

describe('Cosa conta nella media', () => {
  it('si vede il peso di ogni categoria e si escludono quelle già coperte dalle regole', () => {
    const d = emptyData();
    const day = new Date().toISOString().slice(0, 10);
    d.settings.varieEnabled = true;
    d.settings.varieSource = 'registrate';
    d.categories = [{ id: 'c-cibo', name: 'Cibo' }, { id: 'c-bollette', name: 'Bollette' }];
    d.balances = [{ value: 100000, day }];
    d.rules = [{ id: 'g', name: 'Gas', kind: 'expense', amount: 5000, variable: false, rrule: 'FREQ=MONTHLY;BYMONTHDAY=2', start: '2026-01-01', active: true, categoryId: 'c-bollette' }];
    d.oneOffs = [
      { id: 'a', name: 'spesa', kind: 'expense', amount: 14000, day, paid: true, categoryId: 'c-cibo' },
      { id: 'b', name: 'enel', kind: 'expense', amount: 14000, day, paid: true, categoryId: 'c-bollette' },
    ];
    data.value = d;
    const { getAllByTestId, getByLabelText, getByTestId } = render(<Previsione />);
    const righe = getAllByTestId('varie-cat').map((r) => r.textContent ?? '');
    expect(righe).toHaveLength(2);
    expect(righe.some((r) => r.includes('Bollette') && r.includes('ha già regole'))).toBe(true);
    expect((getByLabelText('Conta nella media: Bollette') as HTMLInputElement).checked).toBe(false);
    expect((getByLabelText('Conta nella media: Cibo') as HTMLInputElement).checked).toBe(true);
    expect(getByTestId('varie-now').textContent).toMatch(/1 spese registrate/);
    fireEvent.click(getByLabelText('Conta nella media: Bollette'));
    expect(data.value.settings.varieExcluded).toEqual([]);
    expect(getByTestId('varie-now').textContent).toMatch(/2 spese registrate/);
  });
});

describe('Accantonamento e spese varie', () => {
  it('mostra quante spese varie sta contando', () => {
    const d = emptyData();
    d.balances = [{ value: 100000, day: '2026-11-03' }];
    d.settings.varieEnabled = true;
    d.settings.varieMonthly = 120000;
    data.value = d;
    const { getByTestId } = render(<Previsione />);
    expect((getByTestId('acc-varie').textContent ?? '').replace(/[  ]/g, ' ')).toContain('1.199,94 € al mese'); // 1.200 € al mese, arrotondati al giorno
  });
});

describe('Accantonamento a zero: il perché', () => {
  it('con avanzo negativo spiega quanto servirebbe risparmiare', () => {
    const d = emptyData();
    d.balances = [{ value: 100000, day: '2026-11-03' }];
    d.settings.varieEnabled = true;
    d.settings.varieMonthly = 200000;
    d.rules = [{ id: 'i', name: 'stip', kind: 'income', amount: 150000, variable: false, rrule: 'FREQ=MONTHLY;BYMONTHDAY=5', start: '2026-01-01', active: true }];
    data.value = d;
    const { getByTestId } = render(<Previsione />);
    expect(getByTestId('perche-zero').textContent).toContain('non vuol dire che non puoi');
  });
  it('con un buon avanzo non compare', () => {
    const d = emptyData();
    d.balances = [{ value: 100000, day: '2026-11-03' }];
    d.rules = [{ id: 'i', name: 'stip', kind: 'income', amount: 150000, variable: false, rrule: 'FREQ=MONTHLY;BYMONTHDAY=5', start: '2026-01-01', active: true }];
    data.value = d;
    const { queryByTestId } = render(<Previsione />);
    expect(queryByTestId('perche-zero')).toBeNull();
  });
});
