'use client';
import { Alert02Icon, CheckListIcon, Clock01Icon, NoteEditIcon, TruckDeliveryIcon } from '@hugeicons/core-free-icons';
import type { QualityGroup, QualityReport } from '@dayari/contracts';
import { change, duration, finishChange, rate, rateChange, whole } from '../../lib/report-summary';
import { DataTable, Panel } from '../ui';
import { PagedItems } from '../ui/paged-items';
import { ActivityChart, seriesStyles } from './activity-chart';
import { Metrics, ReportFrame, ShareBars } from './report-frame';

const outcomeNames: Record<string, string> = { HELD: 'Held', REWORKED: 'Reworked', DISCARDED: 'Discarded', RETURNED_TO_VENDOR: 'Returned to supplier' };
const countNames: Record<string, string> = { MATCHED: 'Matched the records', MISMATCH: 'Did not match', STALE: 'Stock moved during the count' };

function DamageTable({ label, first, rows }: { label: string; first: string; rows: QualityGroup[] }) {
  return (
    <PagedItems items={rows}>
      {(page) => <DataTable label={label} mobileStack rows={[...page]} rowKey={(row) => row.id} emptyMessage="No deliveries or damage in this period." columns={[
        { key: 'name', label: first, mobileFullWidth: true, cell: (row) => <strong className="font-medium text-ink">{row.name}</strong> },
        { key: 'received', label: 'Received', align: 'right', cell: (row) => whole(row.received) },
        { key: 'arrived', label: 'Arrived damaged', align: 'right', cell: (row) => whole(row.arrivedDamaged) },
        { key: 'rate', label: 'Arrival damage rate', align: 'right', cell: (row) => rate(row.arrivedDamaged, row.received) },
        { key: 'reported', label: 'Damaged later', align: 'right', cell: (row) => whole(row.reportedDamaged) },
      ]} />}
    </PagedItems>
  );
}

export function QualityReportView({ query }: { query: string | null }) {
  return (
    <ReportFrame<QualityReport> path="reports/quality" query={query} note="The arrival damage rate is items that arrived damaged out of all items received. Damaged later can include items received before this period.">
      {({ current, previous, days, suppliers, products, decisions, counts }, period) => (
        <>
          <Metrics items={[
            { label: 'Arrival damage rate', icon: TruckDeliveryIcon, value: rate(current.arrivedDamaged, current.received), hint: rateChange([current.arrivedDamaged, current.received], [previous.arrivedDamaged, previous.received], period, 'Nothing received') },
            { label: 'Arrived damaged', icon: Alert02Icon, value: whole(current.arrivedDamaged), hint: change(current.arrivedDamaged, previous.arrivedDamaged, period) },
            { label: 'Damaged later', icon: NoteEditIcon, value: whole(current.reportedDamaged), hint: change(current.reportedDamaged, previous.reportedDamaged, period) },
            { label: 'Average time to decide', icon: Clock01Icon, value: duration(current.averageDecisionSeconds), hint: finishChange(current.averageDecisionSeconds, previous.averageDecisionSeconds, period, 'No first decisions') },
            { label: 'Stock counts matched', icon: CheckListIcon, value: current.counts === '0' ? '—' : `${whole(current.countsMatched)} of ${whole(current.counts)}`, hint: rateChange([current.countsMatched, current.counts], [previous.countsMatched, previous.counts], period, 'No stock counts') },
          ]} />
          <ActivityChart title="Damage over time" days={days} series={[
            { key: 'arrivedDamaged', label: 'Arrived damaged', ...seriesStyles.green },
            { key: 'reportedDamaged', label: 'Damaged later', ...seriesStyles.amber },
          ]} />
          <Panel title="Damage by supplier"><DamageTable label="Damage by supplier" first="Supplier" rows={suppliers} /></Panel>
          <Panel title="Damage by product"><DamageTable label="Damage by product" first="Product" rows={products} /></Panel>
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <Panel title="Damage decisions" description="Items decided on in this period">
              <ShareBars label="Items by damage decision" empty="No damage decisions in this period." rows={decisions.map((row) => ({ label: outcomeNames[row.outcome] ?? row.outcome, value: row.items }))} />
            </Panel>
            <Panel title="Stock count results" description="Counts recorded in this period">
              <ShareBars label="Stock counts by result" empty="No stock counts in this period." rows={counts.map((row) => ({ label: countNames[row.status] ?? row.status, value: row.counts }))} />
            </Panel>
          </div>
        </>
      )}
    </ReportFrame>
  );
}
