'use client';
import { useState } from 'react';
import type { Catalogue } from '@dayari/contracts';
import { Button, ErrorNotice, Field, Input, Select } from '../ui';
import { DeliveriesReportView } from './deliveries-report';
import { MoneyReportView } from './money-report';
import { ProductionReportView } from './production-report';
import { QualityReportView } from './quality-report';
import { SummaryReportView } from './report-summary';
import { TeamReportView } from './team-report';

export const periodTabs = { summary: 'Summary', team: 'Team', deliveries: 'Deliveries', money: 'Money', production: 'Production', quality: 'Quality' } as const;
export type PeriodTab = keyof typeof periodTabs;
export const isPeriodTab = (value: string): value is PeriodTab => value in periodTabs;

/** Reports that share one set of dates and filters, so switching tabs keeps them. */
export function PeriodReports({ tab, catalogue, today, from: start }: { tab: PeriodTab; catalogue: Catalogue; today: string; from: string }) {
  const [from, setFrom] = useState(start), [to, setTo] = useState(today), [productId, setProduct] = useState(''), [sourceId, setSource] = useState('');
  const invalid = !from || !to ? 'Choose both dates.' : from > to ? 'The From date must be on or before the To date.' : '';
  const query = invalid ? null : new URLSearchParams({ from, to, ...(productId ? { productId } : {}), ...(sourceId ? { sourceId } : {}) }).toString();
  const ago = (days: number) => new Date(Date.parse(today + 'T00:00:00Z') - days * 86400000).toISOString().slice(0, 10);
  const presets = [{ label: 'Today', from: today }, { label: '7 days', from: ago(6) }, { label: '30 days', from: ago(29) }, { label: 'This month', from: today.slice(0, 8) + '01' }];

  return (
    <section aria-label={`Report ${tab}`} className="space-y-5">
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
      {invalid ? <ErrorNotice message={invalid} /> : null}
      {tab === 'summary' ? <SummaryReportView query={query} /> : null}
      {tab === 'team' ? <TeamReportView query={query} /> : null}
      {tab === 'deliveries' ? <DeliveriesReportView query={query} /> : null}
      {tab === 'money' ? <MoneyReportView query={query} /> : null}
      {tab === 'production' ? <ProductionReportView query={query} /> : null}
      {tab === 'quality' ? <QualityReportView query={query} /> : null}
    </section>
  );
}
