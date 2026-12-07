'use client';
import { useEffect, useState } from 'react';
import { Alert02Icon, CheckmarkCircle02Icon, Clock01Icon, Factory01Icon, TruckDeliveryIcon } from '@hugeicons/core-free-icons';
import type { Catalogue, OverviewCounts, OverviewReport } from '@dayari/contracts';
import { useApiRead } from '../../lib/api';
import { cn } from '../../lib/cn';
import { formatDateTime, plural } from '../../lib/format';
import { change, duration, finishChange } from '../../lib/report-summary';
import { Button, ErrorNotice, Field, Icon, Input, Select, StatSkeleton, card, type IconSpec } from '../ui';
import { ActivityChart } from './activity-chart';

const metrics: { key: keyof OverviewCounts; label: string; icon: IconSpec }[] = [
  { key: 'received', label: 'Items received', icon: TruckDeliveryIcon },
  { key: 'checkedOut', label: 'Items checked out', icon: Factory01Icon },
  { key: 'finished', label: 'Items finished', icon: CheckmarkCircle02Icon },
  { key: 'damaged', label: 'Items damaged', icon: Alert02Icon },
];
const metricGrid = 'grid grid-cols-2 gap-3 max-md:*:last:col-span-2 md:grid-cols-3 xl:grid-cols-5';

function Metric({ label, value, hint, icon }: { label: string; value: string; hint: string; icon: IconSpec }) {
  return (
    <div role="group" aria-label={label} className={cn(card, 'min-w-0 p-4 sm:p-5')}>
      <span className="grid size-10 place-items-center rounded-xl bg-brand-tint text-brand"><Icon icon={icon} size={20} /></span>
      <p className={cn('mt-4 flex min-h-9 items-center font-display leading-tight font-semibold text-ink', value.length > 7 ? 'text-xl' : 'text-3xl')}>{value}</p>
      <p className="mt-1 text-sm text-ink">{label}</p>
      <p className="mt-1 text-xs leading-5 text-grey-2">{hint}</p>
    </div>
  );
}

export function ReportSummary({ catalogue, today, from: start }: { catalogue: Catalogue; today: string; from: string }) {
  const [from, setFrom] = useState(start), [to, setTo] = useState(today), [productId, setProduct] = useState(''), [sourceId, setSource] = useState('');
  const invalid = !from || !to ? 'Choose both dates.' : from > to ? 'The From date must be on or before the To date.' : '';
  const query = new URLSearchParams({ from, to, ...(productId ? { productId } : {}), ...(sourceId ? { sourceId } : {}) });
  const read = useApiRead<OverviewReport>(invalid ? null : `reports/overview?${query}`);
  // Keep the last figures on screen, dimmed, while new ones load.
  const [shown, setShown] = useState<OverviewReport | null>(null);
  useEffect(() => { if (read.data) setShown(read.data); }, [read.data]);

  const ago = (days: number) => new Date(Date.parse(today + 'T00:00:00Z') - days * 86400000).toISOString().slice(0, 10);
  const presets = [{ label: 'Today', from: today }, { label: '7 days', from: ago(6) }, { label: '30 days', from: ago(29) }, { label: 'This month', from: today.slice(0, 8) + '01' }];
  const period = shown ? `previous ${shown.days.length === 1 ? 'day' : plural(shown.days.length, 'day')}` : '';

  return (
    <section aria-label="Report summary" className="space-y-5">
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3 *:min-w-0 lg:grid-cols-4">
          <Field label="From">{(id) => <Input id={id} type="date" max={today} value={from} onChange={(event) => setFrom(event.target.value)} />}</Field>
          <Field label="To">{(id) => <Input id={id} type="date" max={today} value={to} onChange={(event) => setTo(event.target.value)} />}</Field>
          <Field label="Product">{(id) => <Select id={id} label="Product" value={productId || 'ALL'} onChange={(value) => setProduct(value === 'ALL' ? '' : value)} options={[{ value: 'ALL', label: 'All products' }, ...catalogue.products.map((product) => ({ value: product.id, label: product.name }))]} />}</Field>
          <Field label="Supplier">{(id) => <Select id={id} label="Supplier" value={sourceId || 'ALL'} onChange={(value) => setSource(value === 'ALL' ? '' : value)} options={[{ value: 'ALL', label: 'All suppliers' }, ...catalogue.suppliers.flatMap((supplier) => supplier.sources.map((source) => ({ value: source.id, label: `${supplier.name} / ${source.name}` })))]} />}</Field>
        </div>
        <div role="group" aria-label="Date shortcuts" className="flex flex-wrap gap-2">
          {presets.map((preset) => {
            const selected = from === preset.from && to === today;
            return <Button key={preset.label} type="button" size="compact" variant="secondary" aria-pressed={selected} className={selected ? 'border-brand text-brand' : undefined} onClick={() => { setFrom(preset.from); setTo(today); }}>{preset.label}</Button>;
          })}
        </div>
      </div>
      {invalid ? <ErrorNotice message={invalid} /> : read.error ? <ErrorNotice message={read.error} onRetry={read.refresh} /> : !shown ? (
        <div className={metricGrid}>{metrics.map((metric) => <StatSkeleton key={metric.key} />)}</div>
      ) : (
        <div aria-busy={read.loading} className={cn('space-y-5 transition-opacity', read.loading && 'opacity-60')}>
          <div className={metricGrid}>
            {metrics.map((metric) => <Metric key={metric.key} label={metric.label} icon={metric.icon} value={BigInt(shown.current[metric.key]).toLocaleString('en-GB')} hint={change(shown.current[metric.key], shown.previous[metric.key], period)} />)}
            <Metric label="Average time to finish" icon={Clock01Icon} value={shown.current.averageFinishSeconds === null ? '—' : duration(shown.current.averageFinishSeconds)} hint={finishChange(shown.current.averageFinishSeconds, shown.previous.averageFinishSeconds, period)} />
          </div>
          <ActivityChart days={shown.days} />
          <p className="text-xs leading-5 text-grey-2">Updated {formatDateTime(shown.asOf)}. Damaged includes items that arrived damaged. Time to finish runs from checkout until the item is marked finished.</p>
        </div>
      )}
    </section>
  );
}
