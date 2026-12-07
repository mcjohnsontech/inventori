'use client';
import { Alert02Icon, CheckmarkCircle02Icon, Clock01Icon, Factory01Icon, TruckDeliveryIcon } from '@hugeicons/core-free-icons';
import type { OverviewCounts, OverviewReport } from '@dayari/contracts';
import { change, duration, finishChange, whole } from '../../lib/report-summary';
import type { IconSpec } from '../ui';
import { ActivityChart, seriesStyles } from './activity-chart';
import { Metrics, ReportFrame } from './report-frame';

const metrics: { key: keyof OverviewCounts; label: string; icon: IconSpec }[] = [
  { key: 'received', label: 'Items received', icon: TruckDeliveryIcon },
  { key: 'checkedOut', label: 'Items checked out', icon: Factory01Icon },
  { key: 'finished', label: 'Items finished', icon: CheckmarkCircle02Icon },
  { key: 'damaged', label: 'Items damaged', icon: Alert02Icon },
];

export function SummaryReportView({ query }: { query: string | null }) {
  return (
    <ReportFrame<OverviewReport> path="reports/overview" query={query} note="Damaged includes items that arrived damaged. Time to finish runs from checkout until the item is marked finished.">
      {({ current, previous, days }, period) => (
        <>
          <Metrics items={[
            ...metrics.map(({ key, label, icon }) => ({ label, icon, value: whole(current[key]), hint: change(current[key], previous[key], period) })),
            { label: 'Average time to finish', icon: Clock01Icon, value: duration(current.averageFinishSeconds), hint: finishChange(current.averageFinishSeconds, previous.averageFinishSeconds, period, 'No items finished') },
          ]} />
          <ActivityChart days={days} series={[
            { key: 'received', label: 'Received', ...seriesStyles.green },
            { key: 'checkedOut', label: 'Checked out', ...seriesStyles.blue },
            { key: 'finished', label: 'Finished', ...seriesStyles.purple },
            { key: 'damaged', label: 'Damaged', ...seriesStyles.amber },
          ]} />
        </>
      )}
    </ReportFrame>
  );
}
