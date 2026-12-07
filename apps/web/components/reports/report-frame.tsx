'use client';
import { useEffect, useState, type ReactNode } from 'react';
import type { ReportPeriod } from '@dayari/contracts';
import { useApiRead } from '../../lib/api';
import { cn } from '../../lib/cn';
import { formatDateTime, plural } from '../../lib/format';
import { ErrorNotice, Icon, StatSkeleton, card, type IconSpec } from '../ui';

const metricGrid = 'grid grid-cols-2 gap-3 max-md:*:last:col-span-2 md:grid-cols-3 xl:grid-cols-5';

export type MetricItem = { label: string; value: string; hint: string; icon: IconSpec };

/** The five headline cards at the top of a report. */
export function Metrics({ items }: { items: MetricItem[] }) {
  return (
    <div className={metricGrid}>
      {items.map(({ label, value, hint, icon }) => (
        <div key={label} role="group" aria-label={label} className={cn(card, 'min-w-0 p-4 sm:p-5')}>
          <span className="grid size-10 place-items-center rounded-xl bg-brand-tint text-brand"><Icon icon={icon} size={20} /></span>
          <p className={cn('mt-4 flex min-h-9 items-center font-display leading-tight font-semibold text-ink', value.length > 11 ? 'text-base [overflow-wrap:anywhere] sm:text-xl' : value.length > 7 ? 'text-xl' : 'text-3xl')}>{value}</p>
          <p className="mt-1 text-sm text-ink">{label}</p>
          <p className="mt-1 text-xs leading-5 text-grey-2">{hint}</p>
        </div>
      ))}
    </div>
  );
}

/** Labelled horizontal bars: each row's share of the list's total. */
export function ShareBars({ label, rows, empty }: { label: string; rows: { label: string; value: string }[]; empty: string }) {
  const total = rows.reduce((sum, row) => sum + Number(row.value), 0);
  if (!total) return <p className="text-sm text-grey-2">{empty}</p>;
  return (
    <ul aria-label={label} className="space-y-3">
      {rows.map((row) => {
        const share = (Number(row.value) / total) * 100;
        return (
          <li key={row.label} className="text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-ink">{row.label}</span>
              <span className="shrink-0 text-grey-2"><strong className="text-ink">{BigInt(row.value).toLocaleString('en-GB')}</strong> · {share > 0 && share < 1 ? 'under 1' : Math.round(share)}%</span>
            </div>
            <div aria-hidden className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-sunken"><div className="h-full rounded-full bg-brand" style={{ width: `${share}%` }} /></div>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Loads one report for the chosen dates and filters. The last figures stay on
 * screen, dimmed, while new ones load. `query` is null while the dates are invalid.
 */
export function ReportFrame<T extends ReportPeriod & { days: unknown[] }>({ path, query, note, children }: { path: string; query: string | null; note?: string; children: (report: T, period: string) => ReactNode }) {
  const read = useApiRead<T>(query === null ? null : `${path}?${query}`);
  const [shown, setShown] = useState<T | null>(null);
  useEffect(() => { if (read.data) setShown(read.data); }, [read.data]);
  if (query === null) return null;
  if (read.error) return <ErrorNotice message={read.error} onRetry={read.refresh} />;
  if (!shown) return <div className={metricGrid}>{Array.from({ length: 5 }, (_, index) => <StatSkeleton key={index} />)}</div>;
  const period = `previous ${shown.days.length === 1 ? 'day' : plural(shown.days.length, 'day')}`;
  return (
    <div aria-busy={read.loading} className={cn('space-y-5 transition-opacity', read.loading && 'opacity-60')}>
      {children(shown, period)}
      <p className="text-xs leading-5 text-grey-2">Updated {formatDateTime(shown.asOf)}.{note ? ` ${note}` : ''}</p>
    </div>
  );
}
