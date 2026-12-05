'use client';
import { useRef, useState } from 'react';
import type { AcceptedReceipt, SheetStart, UnitLabelJob } from '@dayari/contracts';

import { api, useApiRead } from '../../lib/api';
import { formatDateTime, plural } from '../../lib/format';
import { UnitLabelJobView } from '../labels/unit-label-job-view';
import { Button, DetailSkeleton, ErrorNotice, Select } from '../ui';

type DeliveryUnits = { receiptId: string; receiptLineId: string | null; batchCode: string; units: number; unlabelled: number; unitIds: string[] };
type History = { total: number; pageSize: number; jobs: { id: string; kind: string; totalLabels: number; createdAt: string }[] };
const PROFILE = 'unit-a4-70x35-v2';

/**
 * Print tab of a delivery (owner request 4 Dec 2026): labels for every item of the delivery,
 * or for one product (receipt line). Uses the existing individual-label jobs, so each item keeps
 * one first label and reprints stay explicit.
 */
export function DeliveryLabels({ receipt, receiptLineId, actorId, onScope }: { receipt: AcceptedReceipt; receiptLineId: string; actorId: string; onScope: (scope: string) => void }) {
  const scope = receiptLineId ? `&receiptLineId=${receiptLineId}` : '';
  const units = useApiRead<DeliveryUnits>(`unit-label-options/delivery?receiptId=${receipt.id}${scope}`);
  const history = useApiRead<History>(`unit-label-jobs?page=1&receiptId=${receipt.id}`);
  const [jobId, setJobId] = useState(''), [start, setStart] = useState<SheetStart>({ startSlot: 0, damagedStartSlot: 0 });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const job = useApiRead<UnitLabelJob>(jobId ? `unit-label-jobs/${jobId}` : null);
  // One idempotency key per exact request, so a retried click cannot create a second job.
  const keys = useRef(new Map<string, string>());

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError('');
    try { await work(); } catch (failure) { setError((failure as Error).message); } finally { setBusy(false); }
  }
  async function post<T>(path: string, body: object) {
    const fingerprint = path + JSON.stringify(body);
    const key = keys.current.get(fingerprint) ?? crypto.randomUUID();
    keys.current.set(fingerprint, key);
    const result = await api<T>(path, { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify(body) });
    keys.current.delete(fingerprint);
    return result;
  }
  const create = () => run(async () => {
    const created = await post<UnitLabelJob>('unit-label-jobs', { kind: 'INITIAL', unitIds: units.data!.unitIds, profileId: PROFILE });
    setJobId(created.id); units.refresh(); history.refresh();
  });

  if (jobId) {
    return job.loading ? <DetailSkeleton rows={6} /> : job.error ? <ErrorNotice message={job.error} onRetry={job.refresh} /> : job.data ? (
      <>
        {error ? <ErrorNotice message={error} /> : null}
        <UnitLabelJobView
          key={job.data.id}
          job={job.data}
          actorId={actorId}
          busy={busy}
          pending={false}
          start={start}
          onStart={setStart}
          onBack={() => { setJobId(''); units.refresh(); history.refresh(); }}
          onPrepare={() => void run(async () => { await post(`unit-label-jobs/${job.data!.id}/artifact`, start); job.refresh(); })}
          onReprint={(lineIds, reason) => void run(async () => { const reprint = await post<UnitLabelJob>('unit-label-jobs', { kind: 'REPRINT', originalJobId: job.data!.id, lineIds, reason }); setJobId(reprint.id); history.refresh(); })}
        />
      </>
    ) : null;
  }

  const data = units.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="block w-full text-sm font-medium sm:w-80">
          Labels for
          <Select
            label="Labels for"
            value={receiptLineId || 'ALL'}
            onChange={(value) => onScope(value === 'ALL' ? '' : value)}
            options={[{ value: 'ALL', label: 'All products' }, ...receipt.lines.map((line) => ({ value: line.id, label: `${line.productName} · ${line.variantName}` }))]}
          />
        </label>
      </div>
      {error ? <ErrorNotice message={error} /> : null}
      {units.loading ? <DetailSkeleton rows={2} /> : units.error ? <ErrorNotice message={units.error} onRetry={units.refresh} /> : data ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/[0.07] bg-white px-4 py-3">
          <p className="text-sm">
            <strong className="font-semibold">{plural(data.units, 'item')}</strong>
            {data.unlabelled ? ` · ${data.unlabelled} without a label` : ' · every item has a label'}
            {data.unlabelled > data.unitIds.length ? ` (first ${data.unitIds.length} in this print run)` : ''}
          </p>
          {data.unitIds.length ? (
            <Button disabled={busy} onClick={() => void create()}>{busy ? 'Preparing…' : `Create ${plural(data.unitIds.length, 'label')}`}</Button>
          ) : null}
        </div>
      ) : null}
      {history.data?.jobs.length ? (
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-grey-2">Printed before</p>
          <ul aria-label="Label jobs for this delivery" className="divide-y divide-black/[0.06] border-y border-black/[0.06]">
            {history.data.jobs.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span>{formatDateTime(row.createdAt)} · {plural(row.totalLabels, 'label')}{row.kind === 'REPRINT' ? ' · reprint' : ''}</span>
                <Button variant="ghost" size="compact" onClick={() => setJobId(row.id)}>Open</Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
