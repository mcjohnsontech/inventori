'use client';
import { Alert02Icon, BoxesIcon, Invoice01Icon, MoneyBag02Icon, NoteEditIcon } from '@hugeicons/core-free-icons';
import { fromKobo, toKobo, type MoneyReport } from '@dayari/contracts';
import { change, compactNaira, whole } from '../../lib/report-summary';
import { money } from '../financial';
import { DataTable, Panel, WarningNotice } from '../ui';
import { PagedItems } from '../ui/paged-items';
import { ActivityChart, seriesStyles } from './activity-chart';
import { Metrics, ReportFrame } from './report-frame';

const amount = (value: string | null) => (value === null ? '—' : money(value));
const kobo = (value: string) => toKobo(value).toString();

/** Admin only (owner decision 26 Nov 2026). Sales are not recorded, so this never shows revenue. */
export function MoneyReportView({ query }: { query: string | null }) {
  return (
    <ReportFrame<MoneyReport> path="reports/money" query={query} note="Delivery spend covers every item received, including damaged ones. Possible profit is if all usable stock sold at the prices set by then, before expenses.">
      {({ current, previous, days, valuation, missingCostLines, suppliers, products }, period) => {
        const atStart = (now: string | null, before: string | null) => (now === null ? 'Not enough prices yet' : before === null ? 'Unknown at the start' : `Was ${money(before)} at the start`);
        const uncosted = BigInt(current.received) - BigInt(current.costedItems);
        const unpriced = BigInt(valuation.usableUnits) - BigInt(valuation.pricedUsableUnits);
        const gaps = [
          uncosted > 0n ? `${uncosted.toLocaleString('en-GB')} of ${whole(current.received)} items received in this period have no cost price` : '',
          valuation.unknownCostUnits !== '0' ? `${whole(valuation.unknownCostUnits)} of ${whole(valuation.usableUnits)} usable items have no cost price` : '',
          unpriced > 0n ? `${unpriced.toLocaleString('en-GB')} of ${whole(valuation.usableUnits)} usable items have no selling price` : '',
        ].filter(Boolean);
        return (
          <>
            {gaps.length ? <WarningNotice><strong className="font-semibold">These figures are incomplete.</strong> {gaps.join('; ')}. Each figure only counts items that have the prices it needs.</WarningNotice> : null}
            <Metrics items={[
              { label: 'Delivery spend', icon: Invoice01Icon, value: current.received !== '0' && current.costedItems === '0' ? '—' : money(current.spend), hint: current.received !== '0' && current.costedItems === '0' ? 'No costs entered yet' : change(kobo(current.spend), kobo(previous.spend), period) },
              { label: 'Stock value at cost', icon: BoxesIcon, value: amount(current.stockValue), hint: atStart(current.stockValue, previous.stockValue) },
              { label: 'Possible profit', icon: MoneyBag02Icon, value: amount(current.possibleProfit), hint: atStart(current.possibleProfit, previous.possibleProfit) },
              { label: 'Cost of damaged stock', icon: Alert02Icon, value: amount(current.damagedCost), hint: atStart(current.damagedCost, previous.damagedCost) },
              { label: 'Missing costs', icon: NoteEditIcon, value: whole(missingCostLines), hint: missingCostLines === '0' ? 'Every delivery has its costs' : 'Products in deliveries. Add them in Deliveries' },
            ]} />
            <ActivityChart title="Delivery spend over time" unit="NGN" days={days} series={[{ key: 'spendKobo', label: 'Delivery spend', ...seriesStyles.green }]} format={(value) => money(fromKobo(BigInt(value)))} tick={compactNaira} minimum={100} />
            <Panel title="Spend by supplier">
              <PagedItems items={suppliers}>
                {(rows) => <DataTable label="Spend by supplier" mobileStack rows={[...rows]} rowKey={(row) => row.id} emptyMessage="No deliveries in this period." columns={[
                  { key: 'name', label: 'Supplier', mobileFullWidth: true, cell: (row) => <strong className="font-medium text-ink">{row.name}</strong> },
                  { key: 'received', label: 'Items received', align: 'right', cell: (row) => whole(row.received) },
                  { key: 'missing', label: 'Without a cost', align: 'right', cell: (row) => (BigInt(row.received) - BigInt(row.costedItems)).toLocaleString('en-GB') },
                  { key: 'spend', label: 'Spend', align: 'right', cell: (row) => (row.costedItems === '0' ? '—' : money(row.spend)) },
                ]} />}
              </PagedItems>
            </Panel>
            <Panel title="Stock value by product" description="At the end of this period">
              <PagedItems items={products}>
                {(rows) => <DataTable label="Stock value by product" mobileStack rows={[...rows]} rowKey={(row) => row.id} emptyMessage="No stock at the end of this period." columns={[
                  { key: 'name', label: 'Product', mobileFullWidth: true, cell: (row) => <strong className="font-medium text-ink">{row.name}</strong> },
                  { key: 'usable', label: 'Usable items', align: 'right', cell: (row) => whole(row.usableUnits) },
                  { key: 'cost', label: 'Value at cost', align: 'right', cell: (row) => amount(row.usableCostValue) },
                  { key: 'selling', label: 'Value at selling price', align: 'right', cell: (row) => amount(row.potentialSellingValue) },
                  { key: 'profit', label: 'Possible profit', align: 'right', cell: (row) => amount(row.potentialGrossProfit) },
                ]} />}
              </PagedItems>
            </Panel>
          </>
        );
      }}
    </ReportFrame>
  );
}
