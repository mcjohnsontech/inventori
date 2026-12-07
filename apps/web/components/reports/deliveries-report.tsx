'use client';
import { Alert02Icon, BoxesIcon, Invoice01Icon, TruckDeliveryIcon, UserGroupIcon } from '@hugeicons/core-free-icons';
import type { DeliveryGroup, DeliveriesReport } from '@dayari/contracts';
import { formatDate } from '../../lib/format';
import { average, change, rate, whole } from '../../lib/report-summary';
import { DataTable, Panel } from '../ui';
import { PagedItems } from '../ui/paged-items';
import { ActivityChart, seriesStyles } from './activity-chart';
import { Metrics, ReportFrame } from './report-frame';

function DeliveryTable({ label, first, rows }: { label: string; first: string; rows: DeliveryGroup[] }) {
  return (
    <PagedItems items={rows}>
      {(page) => <DataTable label={label} mobileStack rows={[...page]} rowKey={(row) => row.id} emptyMessage="No deliveries in this period." columns={[
        { key: 'name', label: first, mobileFullWidth: true, cell: (row) => <strong className="font-medium text-ink">{row.name}</strong> },
        { key: 'deliveries', label: 'Deliveries', align: 'right', cell: (row) => whole(row.deliveries) },
        { key: 'received', label: 'Items received', align: 'right', cell: (row) => whole(row.received) },
        { key: 'damaged', label: 'Arrived damaged', align: 'right', cell: (row) => <>{whole(row.arrivedDamaged)} <span className="text-xs text-grey-2">({rate(row.arrivedDamaged, row.received)})</span></> },
        { key: 'last', label: 'Last received', align: 'right', cell: (row) => formatDate(row.lastReceivedAt) },
      ]} />}
    </PagedItems>
  );
}

export function DeliveriesReportView({ query }: { query: string | null }) {
  return (
    <ReportFrame<DeliveriesReport> path="reports/deliveries" query={query} note="Deliveries count on the day they were received in the app, even if the delivery date entered was earlier.">
      {({ current, previous, days, suppliers, products }, period) => (
        <>
          <Metrics items={[
            { label: 'Deliveries', icon: TruckDeliveryIcon, value: whole(current.deliveries), hint: change(current.deliveries, previous.deliveries, period) },
            { label: 'Items received', icon: BoxesIcon, value: whole(current.received), hint: change(current.received, previous.received, period) },
            { label: 'Arrived damaged', icon: Alert02Icon, value: whole(current.arrivedDamaged), hint: change(current.arrivedDamaged, previous.arrivedDamaged, period) },
            { label: 'Suppliers delivering', icon: UserGroupIcon, value: whole(current.suppliers), hint: change(current.suppliers, previous.suppliers, period) },
            { label: 'Items per delivery', icon: Invoice01Icon, value: average(current.received, current.deliveries), hint: current.deliveries === '0' ? 'No deliveries' : previous.deliveries === '0' ? `None in the ${period}` : `Was ${average(previous.received, previous.deliveries)} in the ${period}` },
          ]} />
          <ActivityChart title="Deliveries over time" days={days} series={[
            { key: 'received', label: 'Items received', ...seriesStyles.green },
            { key: 'arrivedDamaged', label: 'Arrived damaged', ...seriesStyles.amber },
          ]} />
          <Panel title="By supplier"><DeliveryTable label="Deliveries by supplier" first="Supplier" rows={suppliers} /></Panel>
          <Panel title="By product"><DeliveryTable label="Deliveries by product" first="Product" rows={products} /></Panel>
        </>
      )}
    </ReportFrame>
  );
}
