'use client';
import { useState } from 'react';
import { Alert02Icon, CheckmarkCircle02Icon, Clock01Icon, Factory01Icon, PackageOpenIcon } from '@hugeicons/core-free-icons';
import { checkoutReasonLabels, type ProductionReport } from '@dayari/contracts';
import { formatDateTime } from '../../lib/format';
import { change, duration, elapsed, finishChange, whole } from '../../lib/report-summary';
import { DataTable, LinkButton, Panel } from '../ui';
import { UnitTrackingDrawer } from '../unit-tracking-drawer';
import { ActivityChart, seriesStyles } from './activity-chart';
import { Metrics, ReportFrame, ShareBars } from './report-frame';

const reasonName = (code: string | null) => (code === null ? 'No reason given' : code in checkoutReasonLabels ? checkoutReasonLabels[code as keyof typeof checkoutReasonLabels] : code);

export function ProductionReportView({ query }: { query: string | null }) {
  const [tracking, setTracking] = useState<string | null>(null);
  return (
    <>
      <ReportFrame<ProductionReport> path="reports/production" query={query} note="Items out now ignores the dates above.">
        {({ asOf, current, previous, days, outcomes, reasons, outNow }, period) => (
          <>
            <Metrics items={[
              { label: 'Items checked out', icon: Factory01Icon, value: whole(current.checkedOut), hint: change(current.checkedOut, previous.checkedOut, period) },
              { label: 'Items finished', icon: CheckmarkCircle02Icon, value: whole(current.finished), hint: change(current.finished, previous.finished, period) },
              { label: 'Damaged in production', icon: Alert02Icon, value: whole(current.damaged), hint: change(current.damaged, previous.damaged, period) },
              { label: 'Average time to finish', icon: Clock01Icon, value: duration(current.averageFinishSeconds), hint: finishChange(current.averageFinishSeconds, previous.averageFinishSeconds, period, 'No items finished') },
              { label: 'Items out now', icon: PackageOpenIcon, value: whole(outNow.total), hint: outNow.longest[0] ? `Longest: ${elapsed(outNow.longest[0].since, asOf)}` : 'Nothing is checked out' },
            ]} />
            <ActivityChart title="Production over time" days={days} series={[
              { key: 'checkedOut', label: 'Checked out', ...seriesStyles.blue },
              { key: 'finished', label: 'Finished', ...seriesStyles.purple },
              { key: 'damaged', label: 'Damaged', ...seriesStyles.amber },
            ]} />
            <div className="grid items-start gap-5 lg:grid-cols-3">
              <Panel title="Where checked-out items are now" description="Items checked out in this period">
                <ShareBars label="Outcome of checked-out items" empty="Nothing was checked out in this period." rows={[
                  { label: 'Finished', value: outcomes.finished }, { label: 'Still out', value: outcomes.stillOut }, { label: 'Damaged', value: outcomes.damaged },
                  ...(outcomes.other === '0' ? [] : [{ label: 'Other', value: outcomes.other }]),
                ]} />
              </Panel>
              <Panel title="Checkout reasons" description="Items checked out in this period">
                <ShareBars label="Items by checkout reason" empty="Nothing was checked out in this period." rows={reasons.map((row) => ({ label: reasonName(row.code), value: row.items }))} />
              </Panel>
              <Panel title="How long items have been out" description="Items out now">
                <ShareBars label="Items out by age" empty="Nothing is checked out." rows={[
                  { label: 'Under 1 day', value: outNow.ages.underOneDay }, { label: '1 to 3 days', value: outNow.ages.oneToThreeDays },
                  { label: '3 to 7 days', value: outNow.ages.threeToSevenDays }, { label: 'Over 7 days', value: outNow.ages.overSevenDays },
                ]} />
              </Panel>
            </div>
            <Panel title="Out the longest" description="Up to 10 items, oldest checkout first">
              <DataTable label="Items out the longest" mobileStack rows={outNow.longest} rowKey={(row) => row.unitId} emptyMessage="Nothing is checked out." columns={[
                { key: 'item', label: 'Item', mobileFullWidth: true, cell: (row) => <><strong className="font-medium text-ink">{row.productName} / {row.variantName}</strong><LinkButton className="block font-mono text-xs" onClick={() => setTracking(row.unitId)}>{row.unitCode}</LinkButton></> },
                { key: 'holder', label: 'Checked out by', cell: (row) => row.holderName },
                { key: 'order', label: 'Order ID', cell: (row) => row.orderReference ?? '—' },
                { key: 'since', label: 'Out for', cell: (row) => <>{elapsed(row.since, asOf)}<span className="block text-xs text-grey-2">Since {formatDateTime(row.since)}</span></> },
              ]} />
            </Panel>
          </>
        )}
      </ReportFrame>
      {tracking ? <UnitTrackingDrawer unitId={tracking} onClose={() => setTracking(null)} /> : null}
    </>
  );
}
