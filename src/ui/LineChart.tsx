import { useState } from 'preact/hooks';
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
const PAD = { l: 8, r: 8, t: 12, b: 24 };
const fmtDay = (d: string) => d.split('-').reverse().join('/');
const compact = (c: Cents) => formatEuro(Math.round(c / 100) * 100).replace(/,00/, '');

/** Grafico a linee in SVG, senza librerie. La parte sotto `threshold` è colorata in rosso. */
export function LineChart({ series, threshold = 0 }: { series: Series[]; threshold?: Cents }) {
  const [sel, setSel] = useState<number | null>(null);
  const all = series.flatMap((s) => s.points.map((p) => p.balance));
  const n = Math.max(0, ...series.map((s) => s.points.length));
  const lo = Math.min(threshold, ...all);
  const hi = Math.max(threshold, ...all);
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
      </p>
    ) : (
      <p class="chart-readout muted" data-testid="chart-hint">
        Scorri il dito sul grafico per vedere la data e l&apos;importo.
      </p>
    )}
    </div>
  );
}
