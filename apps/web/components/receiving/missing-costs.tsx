'use client';
import { useRef, useState } from 'react';
import { purchaseCostEntrySchema, type MissingCostLine, type MissingCostsPage } from '@dayari/contracts';
import { api, useApiRead } from '../../lib/api';
import { formatDate, plural } from '../../lib/format';
import { MoneyOnly } from '../../lib/role';
import { money } from '../financial';
import { Button, ErrorNotice, Input, Pager, SuccessNotice, Textarea } from '../ui';
import { TaskModal } from '../ui/task-modal';

/**
 * Owner decision 26 Nov 2026: Managers receive without costs; an Admin adds the cost per
 * delivery line afterwards, prefilled with that option's last cost. Saved costs can't be edited.
 * 4 Dec 2026: one compact row per delivery, with one form for all its products.
 */
export function MissingCosts({ onSaved }: { onSaved?: () => void }) {
  return <MoneyOnly><MissingCostsPanel onSaved={onSaved} /></MoneyOnly>;
}

type Delivery = { receiptId: string; batchCode: string; supplierName: string; deliveredOn: string; lines: MissingCostLine[] };

function MissingCostsPanel({ onSaved }: { onSaved?: () => void }) {
  const [page, setPage] = useState(1), [open, setOpen] = useState<Delivery | null>(null), [notice, setNotice] = useState('');
  const read = useApiRead<MissingCostsPage>(`financial/missing-costs?page=${page}`, { refreshOnFocus: true });
  if (!read.data?.total && !read.error && !notice) return null;
  const data = read.data;
  const deliveries = new Map<string, Delivery>();
  for (const row of data?.rows ?? []) {
    const group = deliveries.get(row.receiptId) ?? { receiptId: row.receiptId, batchCode: row.batchCode, supplierName: row.supplierName, deliveredOn: row.deliveredOn, lines: [] };
    group.lines.push(row);
    deliveries.set(row.receiptId, group);
  }
  return (
    <section aria-label="Missing purchase costs" className="mb-6 rounded-xl border border-damaged/20 bg-damaged-tint/40">
      <h2 className="px-4 pt-3 text-sm font-semibold text-ink">{data ? `Needing a cost · ${plural(data.total, 'product')} in ${plural(data.deliveries, 'delivery', 'deliveries')}` : 'Needing a cost'}</h2>
      {notice ? <div className="px-4 pt-2"><SuccessNotice message={notice} /></div> : null}
      {read.error ? <div className="px-4 pt-2"><ErrorNotice message={read.error} onRetry={read.refresh} /></div> : null}
      {deliveries.size ? (
        <ul aria-label="Deliveries needing a cost" className="divide-y divide-black/[0.06]">
          {[...deliveries.values()].map((delivery) => (
            <li key={delivery.receiptId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
              <p className="min-w-0 text-sm">
                <span className="font-medium">{delivery.supplierName}</span>
                <span className="text-grey-2"> · {delivery.batchCode} · {formatDate(delivery.deliveredOn)} · {plural(delivery.lines.length, 'product')}</span>
              </p>
              <Button variant="secondary" size="compact" aria-label={`Add costs for ${delivery.batchCode}`} onClick={() => { setOpen(delivery); setNotice(''); }}>Add costs</Button>
            </li>
          ))}
        </ul>
      ) : null}
      {data && data.deliveries > data.pageSize ? <div className="px-4 pb-2"><Pager page={page} pageCount={Math.ceil(data.deliveries / data.pageSize)} total={data.deliveries} onChange={setPage} /></div> : null}
      {open ? (
        <CostsForm
          key={open.receiptId}
          delivery={open}
          onClose={() => setOpen(null)}
          onSaved={(count) => { setOpen(null); setNotice(`${plural(count, 'cost')} saved for ${open.batchCode}.`); read.refresh(); onSaved?.(); }}
        />
      ) : null}
    </section>
  );
}

type Entry = { amount: string; zeroReason: string };

function CostsForm({ delivery, onSaved, onClose }: { delivery: Delivery; onSaved: (count: number) => void; onClose: () => void }) {
  const [entries, setEntries] = useState<Record<string, Entry>>(() => Object.fromEntries(delivery.lines.map((line) => [line.receiptLineId, { amount: line.lastCost ?? '', zeroReason: '' }])));
  const [review, setReview] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const lock = useRef(false), saved = useRef(new Set<string>());
  const filled = delivery.lines.filter((line) => entries[line.receiptLineId]!.amount.trim() && !saved.current.has(line.receiptLineId));
  const zero = (value: string) => /^0(\.0{1,2})?$/.test(value.trim());
  const body = (line: MissingCostLine) => ({ receiptLineId: line.receiptLineId, amount: entries[line.receiptLineId]!.amount.trim(), currency: 'NGN' as const, zeroReason: entries[line.receiptLineId]!.zeroReason.trim() });
  const set = (id: string, next: Partial<Entry>) => setEntries((current) => ({ ...current, [id]: { ...current[id]!, ...next } }));

  function check() {
    if (!filled.length) { setError('Enter at least one cost.'); return; }
    for (const line of filled) {
      const result = purchaseCostEntrySchema.safeParse(body(line));
      if (!result.success) { setError(`${line.productName} · ${line.variantName}: ${result.error.issues.map((issue) => issue.message).join('. ')}`); return; }
    }
    setError(''); setReview(true);
  }
  async function save() {
    if (lock.current) return; lock.current = true; setBusy(true); setError('');
    try {
      for (const line of filled) {
        const data = purchaseCostEntrySchema.parse(body(line)), fingerprint = JSON.stringify(data), storageKey = `dayari_cost_${line.receiptLineId}`;
        const prior = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null'), key = prior?.fingerprint === fingerprint ? prior.key : crypto.randomUUID();
        sessionStorage.setItem(storageKey, JSON.stringify({ key, fingerprint }));
        await api('financial/purchase-costs', { method: 'POST', headers: { 'Idempotency-Key': key }, body: fingerprint });
        sessionStorage.removeItem(storageKey); saved.current.add(line.receiptLineId);
      }
      onSaved(saved.current.size);
    } catch (failure) {
      setError(`${failure instanceof Error ? failure.message : 'A cost could not be saved.'}${saved.current.size ? ` ${plural(saved.current.size, 'cost')} already saved.` : ''} Try again.`);
      setReview(false);
    } finally { setBusy(false); lock.current = false; }
  }

  return (
    <TaskModal title={`Add costs · ${delivery.batchCode}`} open busy={busy} onClose={onClose}>
      <p className="text-sm text-grey-2">{delivery.supplierName} · delivered {formatDate(delivery.deliveredOn)}. Cost per item, including any that arrived damaged. Leave a box empty to add it later. A saved cost can’t be changed.</p>
      {error ? <ErrorNotice message={error} /> : null}
      {review ? (
        <>
          <ul className="divide-y divide-black/[0.06] border-y border-black/[0.06]">
            {filled.map((line) => (
              <li key={line.receiptLineId} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                <span>{line.productName} · {line.variantName} <span className="text-grey-2">({line.receivedQuantity})</span></span>
                <strong>{money(entries[line.receiptLineId]!.amount.trim())} per item</strong>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : `Confirm ${plural(filled.length, 'cost')}`}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => setReview(false)}>Back</Button>
          </div>
        </>
      ) : (
        <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); check(); }}>
          <ul className="divide-y divide-black/[0.06] border-y border-black/[0.06]">
            {delivery.lines.filter((line) => !saved.current.has(line.receiptLineId)).map((line) => {
              const entry = entries[line.receiptLineId]!;
              return (
                <li key={line.receiptLineId} className="grid gap-2 py-2.5 sm:grid-cols-[minmax(0,1fr)_200px] sm:items-center">
                  <span className="min-w-0 text-sm">
                    <span className="font-medium">{line.productName} · {line.variantName}</span>
                    <span className="block text-xs text-grey-2">{plural(Number(line.receivedQuantity), 'item')}{line.lastCost ? ` · last cost ${money(line.lastCost)}` : ''}</span>
                  </span>
                  <Input aria-label={`Cost per item for ${line.productName} ${line.variantName} (NGN)`} inputMode="decimal" placeholder="NGN per item" value={entry.amount} onChange={(event) => set(line.receiptLineId, { amount: event.target.value })} />
                  {zero(entry.amount) ? (
                    <Textarea className="sm:col-span-2" aria-label={`Why was ${line.productName} ${line.variantName} free?`} placeholder="Why was it free? At least 10 characters, e.g. a supplier gift." rows={2} minLength={10} maxLength={2000} value={entry.zeroReason} onChange={(event) => set(line.receiptLineId, { zeroReason: event.target.value })} />
                  ) : null}
                </li>
              );
            })}
          </ul>
          <Button type="submit">Review costs</Button>
        </form>
      )}
    </TaskModal>
  );
}
