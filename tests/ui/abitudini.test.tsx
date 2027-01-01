import { cleanup, fireEvent, render } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyData } from '../../src/storage/backup';
import type { OneOff } from '../../src/domain/types';
import { Abitudini, abitCadence, abitGiorni, abitKind } from '../../src/ui/Abitudini';

const oo = (id: string, name: string, day: string, amount: number): OneOff => ({ id, name, kind: 'expense', amount, day, paid: true, paidOn: day });
const text = (c: Element) => (c.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');

function sample() {
  const d = emptyData();
  d.oneOffs = [
    oo('a1', 'Farmacia', '2026-09-05', 1000), oo('b1', 'Farmacia', '2026-10-05', 2000), oo('c1', 'Farmacia', '2026-11-05', 3000),
    oo('a2', 'Spesa', '2026-09-20', 4000), oo('b2', 'Spesa', '2026-10-20', 6000), oo('c2', 'Spesa', '2026-11-12', 5000),
  ];
  return d;
}

beforeEach(() => {
  abitCadence.value = 'mese';
  abitGiorni.value = '10';
  abitKind.value = 'expense';
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 20, 12));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Abitudini', () => {
  it('senza dati dice che non c è nulla', () => {
    const { getByTestId } = render(<Abitudini d={emptyData()} />);
    expect(getByTestId('abit-vuoto').textContent).toContain('Ancora nessuna uscita');
  });
  it('per mese mostra i totali e la media dei mesi completi', () => {
    const { container, getByTestId } = render(<Abitudini d={sample()} />);
    expect(container.querySelectorAll('[data-testid="abit-bar"]').length).toBeGreaterThanOrEqual(6);
    expect(text(getByTestId('abit-media'))).toContain('80,00');
  });
  it('si cambia ritmo: settimana, due settimane, altro con N giorni', () => {
    const { container, getByText, getByLabelText, getByTestId } = render(<Abitudini d={sample()} />);
    fireEvent.click(getByText('Settimana'));
    expect(container.querySelectorAll('[data-testid="abit-bars"]')[0].querySelectorAll('li')).toHaveLength(8);
    fireEvent.click(getByText('2 settimane'));
    expect(container.querySelectorAll('[data-testid="abit-bars"]')[0].querySelectorAll('li')).toHaveLength(6);
    fireEvent.click(getByText('Altro'));
    fireEvent.input(getByLabelText('Ogni quanti giorni'), { target: { value: '5' } });
    expect(text(getByTestId('abit-media')).length).toBeGreaterThan(0);
    expect(container.querySelectorAll('[data-testid="abit-bars"]')[0].querySelectorAll('li')).toHaveLength(8);
  });
  it('elenca le spese che si ripetono con il loro ritmo', () => {
    const { getByTestId } = render(<Abitudini d={sample()} />);
    const t = text(getByTestId('abit-ricorrenti'));
    expect(t).toContain('Farmacia');
    expect(t).toContain('ogni mese');
  });
  it('mostra anche il giorno della settimana più caro', () => {
    const { container } = render(<Abitudini d={sample()} />);
    expect(text(container)).toContain('Il giorno più caro è');
  });
  it('le entrate non hanno le categorie né il giorno più caro', () => {
    const { container, getByText } = render(<Abitudini d={sample()} />);
    fireEvent.click(getByText('Entrate'));
    expect(text(container)).toContain('Ancora nessuna entrata');
    expect(container.querySelector('[data-testid="abit-categorie"]')).toBeNull();
  });
});
