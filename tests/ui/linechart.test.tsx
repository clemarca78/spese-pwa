import { cleanup, fireEvent, render } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { LineChart } from '../../src/ui/LineChart';

afterEach(cleanup);

const pts = (vals: number[]) => vals.map((balance, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, balance }));

describe('LineChart', () => {
  it('disegna un path per serie e la linea di soglia', () => {
    const { container } = render(
      <LineChart series={[{ label: 'Base', points: pts([100, 50, 80]) }, { label: 'Con spesa', points: pts([100, 20, 50]), dashed: true }]} />,
    );
    expect(container.querySelectorAll('[data-testid="series-path"]')).toHaveLength(2);
    expect(container.querySelector('[data-testid="threshold"]')).not.toBeNull();
  });
  it('evidenzia la parte sotto soglia solo se esiste', () => {
    const below = render(<LineChart series={[{ label: 'Base', points: pts([100, -50, 80]) }]} />);
    expect(below.container.querySelector('[data-testid="below-zero"]')).not.toBeNull();
    cleanup();
    const fine = render(<LineChart series={[{ label: 'Base', points: pts([100, 50, 80]) }]} />);
    expect(fine.container.querySelector('[data-testid="below-zero"]')).toBeNull();
  });
  it('una serie con tono usa il colore delle entrate o delle uscite', () => {
    const { container } = render(
      <LineChart series={[{ label: 'Saldo', points: pts([1, 2]) }, { label: 'Entrate', points: pts([0, 5]), tone: 'in' }, { label: 'Uscite', points: pts([0, 3]), tone: 'out' }]} />,
    );
    expect(container.querySelector('path.tone-in')).not.toBeNull();
    expect(container.querySelector('path.tone-out')).not.toBeNull();
  });
  it('mostra il valore finale di ogni linea, senza sovrapporre le etichette', () => {
    const { container } = render(
      <LineChart series={[{ label: 'Saldo', points: pts([100000, 99000]) }, { label: 'Entrate', points: pts([0, 99500]), tone: 'in' }, { label: 'Uscite', points: pts([0, 100500]), tone: 'out' }]} />,
    );
    const labels = Array.from(container.querySelectorAll('[data-testid="end-label"]'));
    expect(labels.map((l) => (l.textContent ?? '').replace(/ /g, ' '))).toEqual(['990 €', '995 €', '1.005 €']);
    const ys = labels.map((l) => Number(l.getAttribute('y'))).sort((a, b) => a - b);
    expect(ys[1] - ys[0]).toBeGreaterThanOrEqual(11);
    expect(ys[2] - ys[1]).toBeGreaterThanOrEqual(11);
  });
  it('espone il numero di punti', () => {
    const { container } = render(<LineChart series={[{ label: 'Base', points: pts([1, 2, 3, 4]) }]} />);
    expect(container.querySelector('svg')?.getAttribute('data-count')).toBe('4');
  });
  it('non si rompe senza punti', () => {
    const { container } = render(<LineChart series={[{ label: 'Base', points: [] }]} />);
    expect(container.querySelector('svg')).not.toBeNull();
  });
});

describe('LineChart: data sotto soglia e scorrimento', () => {
  it('segna sul grafico il primo giorno sotto la soglia', () => {
    const { container } = render(<LineChart series={[{ label: 'Saldo', points: pts([100, 50, -20, -40]) }]} />);
    expect(container.querySelector('[data-testid="first-below"]')?.textContent).toContain('sotto dal 03/11');
  });
  it('non segna nulla se il saldo resta sopra la soglia', () => {
    const { container } = render(<LineChart series={[{ label: 'Saldo', points: pts([100, 50, 80]) }]} />);
    expect(container.querySelector('[data-testid="first-below"]')).toBeNull();
  });
  it('toccando o scorrendo si legge la data e il valore di ogni serie', () => {
    const { container, getByTestId, queryByTestId } = render(
      <LineChart series={[{ label: 'Saldo previsto', points: pts([100000, 50000, -2000, 30000]) }, { label: 'Uscite', points: pts([0, 1000, 2000, 3000]), tone: 'out' }]} />,
    );
    expect(queryByTestId('chart-readout')).toBeNull();
    const svg = container.querySelector('svg') as SVGSVGElement;
    fireEvent.pointerDown(svg, { clientX: 8 }); // primo punto (senza layout in jsdom la x vale come nel disegno)
    expect(getByTestId('chart-readout').textContent).toContain('01/11/2026');
    expect(getByTestId('chart-readout').textContent).toContain('Saldo previsto');
    fireEvent.pointerDown(svg, { clientX: 332 }); // ultimo punto
    expect(getByTestId('chart-readout').textContent).toContain('04/11/2026');
    expect(getByTestId('chart-readout').textContent).toContain('300');
    expect(container.querySelector('[data-testid="scrub"]')).not.toBeNull();
  });
  it('il valore sotto soglia è in rosso nella lettura', () => {
    const { container, getByTestId } = render(<LineChart series={[{ label: 'Saldo', points: pts([100, -50]) }]} />);
    fireEvent.pointerDown(container.querySelector('svg') as SVGSVGElement, { clientX: 332 });
    expect(getByTestId('chart-readout').querySelector('.neg')).not.toBeNull();
  });
});
