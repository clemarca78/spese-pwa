import { signal } from '@preact/signals';
import { CADENCES, type Cadence, categoryHabits, periodStats, realItems, recurringSpending, trackingStart, weekdayProfile } from '../domain/habits';
import { todayLocal } from '../domain/days';
import { formatEuro } from '../domain/money';
import type { AppData, Kind } from '../domain/types';

/** Ritmo scelto: uno dei predefiniti oppure "altro" con N giorni. */
export const abitCadence = signal('mese');
export const abitGiorni = signal('10');
export const abitKind = signal<Kind>('expense');

const WEEKDAY = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];
const fmtShort = (d: string) => d.split('-').reverse().slice(0, 2).join('/');
const fmtMonth = (d: string) => `${['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'][Number(d.slice(5, 7)) - 1]} ${d.slice(2, 4)}`;

function current(): { cadence: Cadence; count: number; name: string } {
  if (abitCadence.value === 'altro') {
    const n = Math.max(1, Math.min(365, Math.round(Number(abitGiorni.value) || 0)));
    return { cadence: { unit: 'days', n }, count: 8, name: `${n} giorni` };
  }
  const c = CADENCES.find((x) => x.id === abitCadence.value) ?? CADENCES[3];
  return { cadence: c.cadence, count: c.count, name: c.label.toLowerCase() };
}

function Bars({ rows }: { rows: Array<{ key: string; label: string; value: number; note?: string; dim?: boolean }> }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul class="cat-bars" data-testid="abit-bars">
      {rows.map((r) => (
        <li key={r.key} data-testid="abit-bar" class={r.dim ? 'dim' : ''}>
          <div class="cat-bar-head">
            <span>{r.label}{r.note ? <small class="muted"> · {r.note}</small> : null}</span>
            <strong>{formatEuro(r.value)}</strong>
          </div>
          <div class="cat-bar-track"><div class="cat-bar-fill" style={{ width: `${Math.round((r.value / max) * 100)}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

/** Le abitudini: quanto spendi (o incassi) per giorno, settimana, mese… e cosa si ripete. */
export function Abitudini({ d }: { d: AppData }) {
  const today = todayLocal();
  const kind = abitKind.value;
  const { cadence, count, name } = current();
  const since = trackingStart(d);
  const all = realItems(d, today);
  const items = all.filter((i) => i.kind === kind);
  const stats = periodStats(items, cadence, count, today, since);
  const cats = new Map((d.categories ?? []).map((c) => [c.id, c.name]));
  const catName = (id: string | undefined) => (id ? cats.get(id) ?? 'Altro' : 'Senza categoria');
  const habits = kind === 'expense' ? categoryHabits(items, cadence, count, today, since).slice(0, 8) : [];
  const wd = kind === 'expense' ? weekdayProfile(d, today) : { rows: [], days: 0 };
  const rec = recurringSpending(all.filter((i) => i.kind === 'expense')).slice(0, 12);
  const label = (p: { start: string; end: string }) =>
    cadence.unit === 'months' ? (cadence.n === 12 ? p.start.slice(0, 4) : cadence.n === 1 ? fmtMonth(p.start) : `${fmtMonth(p.start)} – ${fmtMonth(p.end)}`)
      : cadence.n === 1 ? fmtShort(p.end) : `${fmtShort(p.start)} – ${fmtShort(p.end)}`;
  const mostWd = wd.rows.length ? wd.rows.reduce((a, b) => (b.average > a.average ? b : a)) : null;
  return (
    <section class="card abitudini" data-testid="abitudini">
      <h3>Abitudini</h3>
      <p class="muted">Quello che è già successo, dalle voci pagate: ti aiuta a vedere quanto e quando spendi.</p>
      <div class="row" role="group" aria-label="Uscite o entrate nelle abitudini">
        <button class={`chip ${kind === 'expense' ? 'active' : ''}`} aria-pressed={kind === 'expense'} onClick={() => (abitKind.value = 'expense')}>Uscite</button>
        <button class={`chip ${kind === 'income' ? 'active' : ''}`} aria-pressed={kind === 'income'} onClick={() => (abitKind.value = 'income')}>Entrate</button>
      </div>
      <div class="row chips" role="group" aria-label="Ritmo">
        {CADENCES.map((c) => (
          <button key={c.id} class={`chip ${abitCadence.value === c.id ? 'active' : ''}`} aria-pressed={abitCadence.value === c.id} onClick={() => (abitCadence.value = c.id)}>{c.label}</button>
        ))}
        <button class={`chip ${abitCadence.value === 'altro' ? 'active' : ''}`} aria-pressed={abitCadence.value === 'altro'} onClick={() => (abitCadence.value = 'altro')}>Altro</button>
      </div>
      {abitCadence.value === 'altro' ? (
        <label class="field">Ogni quanti giorni
          <input inputMode="numeric" aria-label="Ogni quanti giorni" value={abitGiorni.value} onInput={(e) => (abitGiorni.value = e.currentTarget.value)} />
        </label>
      ) : null}

      {items.length === 0 ? <p class="empty" data-testid="abit-vuoto">Ancora nessuna {kind === 'expense' ? 'uscita' : 'entrata'} pagata.</p> : (
        <>
          <h4>{kind === 'expense' ? 'Quanto spendi' : 'Quanto incassi'}: ogni {name}</h4>
          <Bars rows={stats.periods.map((p) => ({ key: p.start, label: label(p), value: p.total, note: p.open ? 'in corso' : p.partial ? 'incompleto' : undefined, dim: p.open || p.partial }))} />
          <p data-testid="abit-media">
            {stats.average !== null
              ? <>Media per {name}: <strong>{formatEuro(stats.average)}</strong> <small class="muted">({stats.complete} {stats.complete === 1 ? 'periodo completo' : 'periodi completi'})</small></>
              : <span class="muted">Non ci sono ancora periodi completi per fare una media{cadence.n === 12 && cadence.unit === 'months' ? ': servono almeno due anni di dati per confrontare gli anni' : ''}.</span>}
          </p>
        </>
      )}

      {wd.rows.length > 0 ? (
        <>
          <h4>Quando spendi di più</h4>
          <p class="muted">Solo le spese che registri tu (non le regole), in media per giorno della settimana, su {wd.days} giorni.{mostWd && mostWd.average > 0 ? ` Il giorno più caro è ${WEEKDAY[mostWd.weekday]}.` : ''}</p>
          <Bars rows={wd.rows.map((r) => ({ key: String(r.weekday), label: WEEKDAY[r.weekday], value: r.average }))} />
        </>
      ) : null}

      {habits.length > 0 ? (
        <>
          <h4>Per categoria, ogni {name}</h4>
          <ul class="items" data-testid="abit-categorie">
            {habits.map((h) => {
              const diff = h.average > 0 ? Math.round(((h.last - h.average) / h.average) * 100) : 0;
              return (
                <li class="drop" key={h.categoryId ?? '__none'}>
                  <span>{catName(h.categoryId)}</span>
                  <span>
                    <strong>{formatEuro(h.average)}</strong> <small class="muted">in media</small>
                    {' · '}ultimo {formatEuro(h.last)}
                    {Math.abs(diff) >= 10 ? <small class={diff > 0 ? 'neg' : 'pos'}> {diff > 0 ? '▲' : '▼'} {Math.abs(diff)}%</small> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}

      <h4>Spese che si ripetono</h4>
      {rec.length === 0 ? <p class="muted" data-testid="abit-rec-vuoto">Nessuna spesa si ripete ancora con un ritmo regolare (servono almeno 3 volte).</p> : (
        <ul class="items" data-testid="abit-ricorrenti">
          {rec.map((r) => (
            <li class="drop" key={r.name}>
              <span>{r.name}<small class="muted"> · {r.cadence}, {r.count} volte</small></span>
              <span>~{formatEuro(r.amount)} <small class="muted">prossima ~{r.next.split('-').reverse().join('/')}</small></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
