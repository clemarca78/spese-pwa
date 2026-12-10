import { signal } from '@preact/signals';
import { useState } from 'preact/hooks';
import { type CategoryTotal, monthlyTotals } from '../domain/categories';
import { monthLabel } from '../domain/days';
import { formatEuro } from '../domain/money';
import type { AppData, Kind } from '../domain/types';

/** Uscite o entrate nei grafici per categoria. */
export const graficoTipo = signal<Kind>('expense');

const MONTH_SHORT = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const compact = (c: number) => (c >= 100000 ? `${Math.round(c / 10000) / 10}k`.replace('.', ',') : String(Math.round(c / 100)));

export function KindToggle() {
  return (
    <div class="row" role="group" aria-label="Uscite o entrate">
      <button class={`chip ${graficoTipo.value === 'expense' ? 'active' : ''}`} aria-pressed={graficoTipo.value === 'expense'} onClick={() => (graficoTipo.value = 'expense')}>Mostra uscite</button>
      <button class={`chip ${graficoTipo.value === 'income' ? 'active' : ''}`} aria-pressed={graficoTipo.value === 'income'} onClick={() => (graficoTipo.value = 'income')}>Mostra entrate</button>
    </div>
  );
}

/** Barre orizzontali ordinate: una per categoria, la più grande in alto. Nome, importo e quota sono scritti, non solo colorati. */
export function CategoryBars({ totals, nameOf }: { totals: CategoryTotal[]; nameOf: (id: string | undefined) => string }) {
  const kind = graficoTipo.value;
  const rows = totals
    .map((t) => ({ id: t.categoryId, value: kind === 'expense' ? t.expense : t.income }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value);
  const sum = rows.reduce((s, r) => s + r.value, 0);
  if (rows.length === 0) return <p class="muted" data-testid="cat-bars-empty">Nessuna {kind === 'expense' ? 'uscita' : 'entrata'} nel periodo.</p>;
  const max = rows[0].value;
  return (
    <ul class="cat-bars" data-testid="cat-bars" aria-label={kind === 'expense' ? 'Uscite per categoria' : 'Entrate per categoria'}>
      {rows.map((r) => (
        <li key={r.id ?? '__none'} data-testid="cat-bar">
          <div class="cat-bar-head">
            <span>{nameOf(r.id)}</span>
            <span><strong>{formatEuro(r.value)}</strong> <small class="muted">{Math.round((r.value / sum) * 100)}%</small></span>
          </div>
          <div class="cat-bar-track"><div class="cat-bar-fill" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

const W = 340;
const H = 150;
const PAD = { l: 6, r: 6, t: 14, b: 22 };

/** Colonne mese per mese (ultimi 12 mesi) per tutte le categorie o per una sola. Si tocca una colonna per leggerne l'importo. */
export function CategoryTrend({ data, endMonth, categories }: { data: AppData; endMonth: string; categories: Array<{ id: string; name: string }> }) {
  const kind = graficoTipo.value;
  const [cat, setCat] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const rows = monthlyTotals(data, endMonth, 12, kind, cat);
  const sel = rows.find((r) => r.month === picked) ?? rows[rows.length - 1];
  const max = Math.max(1, ...rows.map((r) => r.total));
  const slot = (W - PAD.l - PAD.r) / rows.length;
  const bw = slot - 6;
  const base = H - PAD.b;
  const avg = Math.round(rows.reduce((s, r) => s + r.total, 0) / rows.length);
  return (
    <div class="cat-trend" data-testid="cat-trend">
      <h4>Mese per mese</h4>
      <label class="field">Categoria
        <select aria-label="Categoria dell'andamento" value={cat} onChange={(e) => setCat(e.currentTarget.value)}>
          <option value="">Tutte le categorie</option>
          <option value="__none">Senza categoria</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <svg viewBox={`0 0 ${W} ${H}`} class="chart" role="img" aria-label={`${kind === 'expense' ? 'Uscite' : 'Entrate'} per mese, ultimi 12 mesi`}>
        <line x1={PAD.l} x2={W - PAD.r} y1={base} y2={base} class="chart-zero" />
        {rows.map((r, i) => {
          const h = r.total > 0 ? Math.max(2, (r.total / max) * (base - PAD.t)) : 0;
          const x = PAD.l + i * slot + 3;
          const isSel = r.month === sel.month;
          return (
            <g key={r.month} data-testid="trend-col" onClick={() => setPicked(r.month)}>
              <rect x={PAD.l + i * slot} y={PAD.t} width={slot} height={H - PAD.t} fill="transparent" />
              {h > 0 ? <rect x={x} y={base - h} width={bw} height={h} rx="3" class={`trend-bar ${isSel ? 'sel' : ''}`}><title>{`${monthLabel(r.month)}: ${formatEuro(r.total)}`}</title></rect> : null}
              {isSel && r.total > 0 ? <text x={x + bw / 2} y={base - h - 3} text-anchor="middle" class="chart-end">{compact(r.total)}</text> : null}
              <text x={x + bw / 2} y={H - 7} text-anchor="middle" class="chart-label">{MONTH_SHORT[Number(r.month.slice(5)) - 1]}</text>
            </g>
          );
        })}
      </svg>
      <p data-testid="trend-caption"><strong>{monthLabel(sel.month)}</strong>: {formatEuro(sel.total)} <small class="muted">· media dei 12 mesi {formatEuro(avg)}</small></p>
    </div>
  );
}
