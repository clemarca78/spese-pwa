import { signal } from '@preact/signals';
import { todayLocal } from '../domain/days';
import { formatEuro } from '../domain/money';
import { searchItems } from '../domain/search';
import type { AppData } from '../domain/types';
import { viewMonth } from './Mese';

export const ricerca = signal('');
const fmtDay = (d: string) => d.split('-').reverse().join('/');

/** Ricerca su tutte le voci, non solo sul mese che stai guardando. Toccando un risultato si va al suo mese. */
export function Cerca({ d }: { d: AppData }) {
  const q = ricerca.value;
  const res = q.trim() ? searchItems(d, q, todayLocal()) : null;
  const cats = new Map((d.categories ?? []).map((c) => [c.id, c.name]));
  return (
    <section class="card cerca" data-testid="cerca">
      <label class="field">Cerca nelle spese
        <input type="search" aria-label="Cerca nelle spese" placeholder="Nome, descrizione, categoria, importo o data" value={q}
          onInput={(e) => (ricerca.value = e.currentTarget.value)} />
      </label>
      {res ? (
        res.total === 0 ? <p class="empty" data-testid="cerca-vuoto">Nessuna voce trovata.</p> : (
          <>
            <p class="muted" data-testid="cerca-totali">
              {res.total} {res.total === 1 ? 'voce' : 'voci'}
              {res.expense > 0 ? ` · uscite ${formatEuro(res.expense)}` : ''}
              {res.income > 0 ? ` · entrate ${formatEuro(res.income)}` : ''}
              {res.total > res.items.length ? ` · mostro le ultime ${res.items.length}` : ''}
            </p>
            <ul class="items">
              {res.items.map((i) => (
                <li class="drop" key={i.key} data-testid="cerca-riga">
                  <span>
                    <button class="link" aria-label={`Vai a ${i.day.slice(0, 7)}: ${i.name}`} onClick={() => { viewMonth.value = i.day.slice(0, 7); }}>{fmtDay(i.day)}</button>
                    {' · '}{i.name}
                    {i.categoryId && cats.get(i.categoryId) ? <span class="muted"> · {cats.get(i.categoryId)}</span> : null}
                    {i.note ? <span class="muted"><br />{i.note}</span> : null}
                  </span>
                  <span class={i.kind === 'income' ? 'pos' : ''}>{i.kind === 'income' ? '+' : '−'}{formatEuro(i.amount)}</span>
                </li>
              ))}
            </ul>
          </>
        )
      ) : null}
    </section>
  );
}
