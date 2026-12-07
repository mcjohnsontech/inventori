'use client';
import { Alert02Icon, CheckmarkCircle02Icon, Factory01Icon, NoteEditIcon, UserGroupIcon } from '@hugeicons/core-free-icons';
import type { TeamReport, TeamRow } from '@dayari/contracts';
import { roleLabel } from '../../lib/format';
import { change, whole } from '../../lib/report-summary';
import { Badge, DataTable, Panel } from '../ui';
import { PagedItems } from '../ui/paged-items';
import { ActivityChart, seriesStyles } from './activity-chart';
import { Metrics, ReportFrame } from './report-frame';

/** Admin only (owner decision 7 Dec 2026): it compares staff by name. */
export function TeamReportView({ query }: { query: string | null }) {
  const number = (key: 'deliveries' | 'itemsReceived' | 'checkedOut' | 'finished' | 'damageReported' | 'missingReasons', label: string) => ({ key, label, align: 'right' as const, cell: (row: TeamRow) => whole(row[key]) });
  return (
    <ReportFrame<TeamReport> path="reports/team" query={query} note="Finished and missing reasons are listed under the person who checked the item out.">
      {({ current, previous, days, people }, period) => (
        <>
          <Metrics items={[
            { label: 'People active', icon: UserGroupIcon, value: whole(current.peopleActive), hint: change(current.peopleActive, previous.peopleActive, period) },
            { label: 'Items checked out', icon: Factory01Icon, value: whole(current.checkedOut), hint: change(current.checkedOut, previous.checkedOut, period) },
            { label: 'Items finished', icon: CheckmarkCircle02Icon, value: whole(current.finished), hint: change(current.finished, previous.finished, period) },
            { label: 'Damage reported', icon: Alert02Icon, value: whole(current.damageReported), hint: change(current.damageReported, previous.damageReported, period) },
            { label: 'Missing reasons', icon: NoteEditIcon, value: whole(current.missingReasons), hint: change(current.missingReasons, previous.missingReasons, period) },
          ]} />
          <ActivityChart title="Team activity over time" days={days} series={[
            { key: 'checkedOut', label: 'Checked out', ...seriesStyles.blue },
            { key: 'finished', label: 'Finished', ...seriesStyles.purple },
            { key: 'damaged', label: 'Damage reported', ...seriesStyles.amber },
          ]} />
          <Panel title="Each person">
            <PagedItems items={people}>
              {(rows) => <DataTable label="Activity by person" mobileStack rows={[...rows]} rowKey={(row) => row.userId} emptyMessage="No staff yet." columns={[
                { key: 'name', label: 'Person', mobileFullWidth: true, cell: (row) => <><strong className="font-medium text-ink">{row.name}</strong>{row.active ? null : <> <Badge tone="neutral">Deactivated</Badge></>}<span className="block text-xs text-grey-2">{roleLabel(row.role)}</span></> },
                number('deliveries', 'Deliveries'), number('itemsReceived', 'Items received'), number('checkedOut', 'Checked out'), number('finished', 'Finished'), number('damageReported', 'Damage reported'), number('missingReasons', 'Missing reasons'),
              ]} />}
            </PagedItems>
          </Panel>
        </>
      )}
    </ReportFrame>
  );
}
