import { useState } from 'preact/hooks';
import type { ChartMarker } from '../domain/forecast';
import { formatEuro } from '../domain/money';
import type { Cents, ForecastPoint } from '../domain/types';

export interface Series {
  label: string;
  points: ForecastPoint[];
  dashed?: boolean;
  /** Colore: verde per le entrate, rosso per le uscite. */
  tone?: 'in' | 'out';
}

const W = 340;
const H = 200;
const PAD = { l: 8, r: 8, t: 20, b: 24 };
const fmtDay = (d: string) => d.split('-').reverse().join('/');
const compact = (c: Cents) => formatEuro(Math.round(c / 100) * 100).replace(/,00/, '');

/** Grafico a linee in SVG, senza librerie. La parte sotto `threshold` è colorata in rosso. */
export function LineChart({ series, threshold = 0, markers = [], notes = {}, marginLine }: {
  series: Series[];
  threshold?: Cents;
  /** Eventi da etichettare sulla prima serie (i più importanti per primi). */
  markers?: ChartMarker[];
  /** Per ogni giorno, le voci da mostrare quando lo si tocca. */
  notes?: Record<string, string>;
  /** Margine da tenere sul conto: linea tratteggiata. */
  marginLine?: Cents;
}) {
  const [sel, setSel] = useState<number | null>(null);
  const all = series.flatMap((s) => s.points.map((p) => p.balance));
  const n = Math.max(0, ...series.map((s) => s.points.length));
  const showMargin = marginLine !== undefined && marginLine > 0;
  const lo = Math.min(threshold, ...all);
  const hi = Math.max(threshold, showMargin ? (marginLine as number) : threshold, ...all);
  const span = hi - lo || 1;
  const x = (i: number) => PAD.l + (n <= 1 ? (W - PAD.l - PAD.r) / 2 : (i / (n - 1)) * (W - PAD.l - PAD.r));
  const y = (v: Cents) => PAD.t + (1 - (v - lo) / span) * (H - PAD.t - PAD.b);
  const path = (pts: ForecastPoint[]) =>
    pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.balance).toFixed(1)}`).join(' ');
  const anyBelow = series.some((s) => s.points.some((p) => p.balance < threshold));
  const ty = y(threshold);
  const first = series[0]?.points[0];
  const last = series[0]?.points.at(-1);
  // valore finale di ogni linea, con le etichette distanziate di almeno 11 px
  const MIN_GAP = 11;
  const ends = series
    .map((s, i) => ({ i, tone: s.tone, value: s.points.at(-1)?.balance, y: 0 }))
    .filter((e): e is { i: number; tone: Series['tone']; value: number; y: number } => e.value !== undefined)
    .map((e) => ({ ...e, y: y(e.value) - 5 }))
    .sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < MIN_GAP) ends[k].y = ends[k - 1].y + MIN_GAP;

  // primo giorno sotto la soglia (sulla prima serie, il saldo)
  const firstIdx = series[0]?.points.findIndex((p) => p.balance < threshold) ?? -1;
  const firstPt = firstIdx >= 0 ? series[0].points[firstIdx] : undefined;
  // etichette sul saldo: prima il punto più basso, poi gli eventi; si salta quella che si sovrappone a una già messa
  type Placed = { key: string; x: number; y: number; text: string; cls: string; dotX: number; dotY: number; dotCls: string };
  const base = series[0]?.points ?? [];
  const boxes: Array<[number, number, number, number]> = [];
  const FONT_W = 5.4;
  if (firstPt) boxes.push([firstIdx >= 0 ? x(firstIdx) - (x(firstIdx) > W * 0.6 ? 80 : 0) : 0, PAD.t - 12, 80, 12]);
  boxes.push([W - 60, 0, 60, H]); // valori finali a destra
  const placeLabel = (key: string, idx: number, text: string, cls: string, dotCls: string, above: boolean): Placed | null => {
    const w = text.length * FONT_W;
    const cx = Math.max(PAD.l + w / 2, Math.min(W - 62 - w / 2, x(idx)));
    const ly = Math.max(PAD.t + 8, Math.min(H - PAD.b - 3, y(base[idx].balance) + (above ? -8 : 14)));
    const box: [number, number, number, number] = [cx - w / 2, ly - 10, w, 12];
    if (boxes.some(([bx, by, bw, bh]) => box[0] < bx + bw && box[0] + box[2] > bx && box[1] < by + bh && box[1] + box[3] > by)) return null;
    boxes.push(box);
    return { key, x: cx, y: ly, text, cls, dotX: x(idx), dotY: y(base[idx].balance), dotCls };
  };
  const placed: Placed[] = [];
  let minIdx = 0;
  base.forEach((pt, i) => { if (pt.balance < base[minIdx].balance) minIdx = i; });
  if (base.length > 2 && minIdx > 0) {
    const m = placeLabel('min', minIdx, `minimo ${compact(base[minIdx].balance)} · ${fmtDay(base[minIdx].day).slice(0, 5)}`, 'chart-min-label', 'chart-min-dot', false);
    if (m) placed.push(m);
  }
  const dayIdx = new Map(base.map((pt, i) => [pt.day, i]));
  for (const mk of markers) {
    const i = dayIdx.get(mk.day);
    if (i === undefined || i === 0) continue;
    const l = placeLabel(`${mk.day}-${mk.tone}`, i, mk.label, `chart-mk-label tone-${mk.tone}`, `chart-mk-dot tone-${mk.tone}`, mk.tone === 'in' || (i === minIdx && placed.some((q) => q.key === 'min')));
    if (l) placed.push(l);
  }
  const pick = (e: PointerEvent) => {
    if (n < 1) return;
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const vx = rect.width > 0 ? ((e.clientX - rect.left) / rect.width) * W : e.clientX;
    const i = n <= 1 ? 0 : Math.round(((vx - PAD.l) / (W - PAD.l - PAD.r)) * (n - 1));
    setSel(Math.max(0, Math.min(n - 1, i)));
  };
  const cur = sel !== null && sel < n ? sel : null;
  const curDay = cur !== null ? series[0]?.points[cur]?.day : undefined;

  return (
    <div class="chart-wrap">
    <svg viewBox={`0 0 ${W} ${H}`} class="chart chart-touch" role="img" data-count={series[0]?.points.length ?? 0}
      aria-label={series.map((s) => s.label).join(' / ')}
      onPointerDown={pick} onPointerMove={(e) => { if (e.buttons > 0 || e.pointerType === 'touch') pick(e); }}>
      <defs>
        <clipPath id="below-clip"><rect x="0" y={ty} width={W} height={Math.max(0, H - ty)} /></clipPath>
      </defs>
      <line data-testid="threshold" x1={PAD.l} x2={W - PAD.r} y1={ty} y2={ty} class="chart-zero" />
      {series.map((s, i) => (
        <path key={s.label} data-testid="series-path" d={path(s.points)} fill="none"
          class={`chart-line s${i}${s.tone ? ` tone-${s.tone}` : ''}`} stroke-dasharray={s.dashed ? '5 4' : undefined} />
      ))}
      {anyBelow
        ? series.map((s) => (
            <path key={`b-${s.label}`} data-testid="below-zero" d={path(s.points)} fill="none"
              class="chart-below" clip-path="url(#below-clip)" />
          ))
        : null}
      <text x={PAD.l} y={Math.max(PAD.t + 8, ty - 3)} class="chart-label">0</text>
      <text x={PAD.l} y={H - 6} class="chart-label">{first ? fmtDay(first.day) : ''}</text>
      <text x={W - PAD.r} y={H - 6} text-anchor="end" class="chart-label">{last ? fmtDay(last.day) : ''}</text>
      {[...ends].sort((a, b) => a.i - b.i).map((e) => (
        <text key={e.i} data-testid="end-label" x={W - PAD.r} y={e.y} text-anchor="end"
          class={`chart-end s${e.i}${e.tone ? ` tone-${e.tone}` : ''}`}>{compact(e.value)}</text>
      ))}
      {showMargin ? (
        <g data-testid="margin-line">
          <line x1={PAD.l} x2={W - PAD.r} y1={y(marginLine as number)} y2={y(marginLine as number)} class="chart-margin" />
          <text x={PAD.l + 2} y={y(marginLine as number) - 3} class="chart-margin-label">margine {compact(marginLine as number)}</text>
        </g>
      ) : null}
      {placed.map((l) => (
        <g key={l.key} data-testid={l.key === 'min' ? 'min-marker' : 'event-marker'}>
          <circle cx={l.dotX} cy={l.dotY} r="3.5" class={l.dotCls} />
          <text x={l.x} y={l.y} text-anchor="middle" class={l.cls}>{l.text}</text>
        </g>
      ))}
      {firstPt ? (
        <g data-testid="first-below">
          <line x1={x(firstIdx)} x2={x(firstIdx)} y1={PAD.t} y2={H - PAD.b} class="chart-first-line" />
          <circle cx={x(firstIdx)} cy={y(firstPt.balance)} r="4" class="chart-first-dot" />
          <text x={x(firstIdx)} y={PAD.t - 2} text-anchor={x(firstIdx) > W * 0.6 ? 'end' : 'start'} class="chart-first-label">sotto dal {fmtDay(firstPt.day).slice(0, 5)}</text>
        </g>
      ) : null}
      {cur !== null ? (
        <g data-testid="scrub" pointer-events="none">
          <line x1={x(cur)} x2={x(cur)} y1={PAD.t} y2={H - PAD.b} class="chart-scrub" />
          {series.map((s, i) => (s.points[cur] ? <circle key={s.label} cx={x(cur)} cy={y(s.points[cur].balance)} r="3.5" class={`chart-scrub-dot s${i}${s.tone ? ` tone-${s.tone}` : ''}`} /> : null))}
        </g>
      ) : null}
    </svg>
    {curDay ? (
      <p class="chart-readout" data-testid="chart-readout" aria-live="polite">
        <strong>{fmtDay(curDay)}</strong>
        {series.map((s) => (s.points[cur as number] ? <span key={s.label}> · {s.label}: <span class={s.points[cur as number].balance < threshold ? 'neg' : ''}>{formatEuro(s.points[cur as number].balance)}</span></span> : null))}
        {notes[curDay] ? <span class="chart-notes" data-testid="chart-notes"><br />{notes[curDay]}</span> : null}
      </p>
    ) : (
      <p class="chart-readout muted" data-testid="chart-hint">
        Scorri il dito sul grafico per vedere la data e l&apos;importo.
      </p>
    )}
    </div>
  );
}
