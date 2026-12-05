'use client';
import { ProductPricing } from '../financial';
import { useCanSeeMoney } from '../../lib/role';
import { PagedItems } from '../ui/paged-items';
import { formatDate } from '../../lib/format';
import { useEffect, useRef, useState } from 'react';
import type { ProductPrices } from '@dayari/contracts';
import { api } from '../../lib/api';
import {
  lagosDate,
  receiptSchema,
  type AcceptedReceipt,
  type ReceivingOptions,
  type Catalogue,
} from '@dayari/contracts';

import {
  Badge,
  DetailsDrawer,
  Button,
  Checkbox,
  Code,
  Field,
  Footnote,
  Input,
  LinkButton,
  SearchInput,
  Select,
  Textarea,
  card,
} from '../ui';
import { notifyAuthFailure } from '../../lib/api';
import { cn } from '../../lib/cn';
import { WizardShell } from '../wizard/wizard-shell';
import { Totals } from './totals';
import { ProductWizard, SupplierWizard, saveFirstPrice, validPrice } from '../catalogue/setup-wizards';

type DraftLine = {
  skuId: string;
  usableQuantity: string;
  damagedQuantity: string;
  damageReason: string;
  purchaseCost?: {amount:string;currency:'NGN';zeroReason:string} | null;
};

async function post(path: string, init?: RequestInit) {
  const response = await fetch(`/api/${path}`, init);
  notifyAuthFailure(response);
  const result = await response.json();
  if (!response.ok) {
    throw new Error(
      typeof result.message === 'string'
        ? result.message
        : 'Check the receiving details and try again.',
    );
  }
  return result;
}

export function ReceiveWizard({
  options: initialOptions,
  onClose,
  onSaved,
  onCatalogueChanged,
}: {
  options: ReceivingOptions;
  onClose: () => void;
  onSaved: (receipt: AcceptedReceipt) => void;
  onCatalogueChanged?: (catalogue: Catalogue) => void;
}) {
  const [options, setOptions] = useState(initialOptions);
  const [pricingSku, setPricingSku] = useState<ReceivingOptions['skus'][number] | null>(null);
  const [registration, setRegistration] = useState<Catalogue | null>(null);
  const [vendorRegistration, setVendorRegistration] = useState<Catalogue | null>(null);
  const [registering, setRegistering] = useState(false);
  const [step, setStep] = useState(0);
  // Owner decision 26 Nov 2026: only an Admin enters purchase costs or views selling prices.
  const seeMoney = useCanSeeMoney();
  const [supplierId, setSupplierId] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [deliveredOn, setDeliveredOn] = useState(lagosDate());
  const [invoiceReference, setInvoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submitting = useRef(false);
  // Owner request 5 Dec 2026: when a product has no selling price yet, the Admin enters it here,
  // beside the cost. It is saved as the product's first price once the delivery is confirmed.
  const [newPrices, setNewPrices] = useState<Record<string, string>>({});
  const [priced, setPriced] = useState<Record<string, boolean>>({});
  const productIds = [...new Set(lines.map((line) => options.skus.find((sku) => sku.id === line.skuId)?.productId).filter(Boolean) as string[])].sort().join(',');
  useEffect(() => {
    if (!seeMoney || step !== 2 || pricingSku || !productIds) return;
    let live = true;
    Promise.all(productIds.split(',').map((id) => api<ProductPrices>(`financial/products/${id}/prices`).then((row) => [id, row.productPrice !== null || row.variants.some((variant) => variant.ownPrice !== null)] as const).catch(() => [id, true] as const)))
      .then((rows) => { if (live) setPriced(Object.fromEntries(rows)); });
    return () => { live = false; };
  }, [seeMoney, step, pricingSku, productIds]);

  async function openVendor() {
    setRegistering(true); setError('');
    try { setVendorRegistration(await post('catalogue')); }
    catch (failure) { setError((failure as Error).message); }
    finally { setRegistering(false); }
  }
  async function vendorSaved(result: {id:string;source:{id:string}}) {
    const [refreshed,catalogue]: [ReceivingOptions,Catalogue] = await Promise.all([post('receiving/options'),post('catalogue')]);
    setOptions(refreshed); setSupplierId(result.id); setSourceId(result.source.id);
    onCatalogueChanged?.(catalogue); setVendorRegistration(null);
  }

  async function openRegistration() {
    setRegistering(true);
    setError('');
    try {
      const catalogue: Catalogue = await post('catalogue');
      if (!catalogue.suppliers.some(supplier => supplier.sources.some(source => source.id === sourceId && source.skuPrefix))) throw new Error('Ask an Admin to set this location’s code prefix before adding products. Products that already have codes can still be received.');
      setRegistration(catalogue);
    }
    catch (failure) { setError((failure as Error).message); }
    finally { setRegistering(false); }
  }

  async function registered(skus: { id: string }[]) {
    // Keep the wizard mounted: the receipt draft survives registration and cancellation.
    const [refreshed, catalogue]: [ReceivingOptions, Catalogue] = await Promise.all([post('receiving/options'), post('catalogue')]);
    setOptions(refreshed);
    setLines(previous => [...previous, ...skus.filter(sku => !previous.some(line => line.skuId === sku.id)).map(sku => ({ skuId: sku.id, usableQuantity: '0', damagedQuantity: '0', damageReason: '' }))]);
    setProductSearch('');
    onCatalogueChanged?.(catalogue);
    setRegistration(null);
  }

  const supplier = options.suppliers.find((item) => item.id === supplierId);
  const source = supplier?.sources.find((item) => item.id === sourceId);
  const available = options.skus.filter((item) => item.sourceId === sourceId);
  const products = [...new Map(available.map((sku) => [sku.productId, sku.productName])).entries()];

  const usable = lines.reduce((sum, row) => sum + Number(row.usableQuantity || 0), 0);
  const damaged = lines.reduce((sum, row) => sum + Number(row.damagedQuantity || 0), 0);

  function change(index: number, patch: Partial<DraftLine>) {
    setLines((previous) =>
      previous.map((line, position) => (position === index ? { ...line, ...patch } : line)),
    );
  }

  function changeStep(next: number) {
    setError('');

    if (next > step && step === 1 && !lines.length) {
      setError('Select at least one variant to receive.');
      return;
    }

    if (next > step && step === 2) {
      if (options.serializationActive && usable + damaged > (options.unitLimit ?? 10000)) {
        setError('A receipt supports at most 10,000 physical units. Record larger deliveries as separate receipts.');
        return;
      }
      const valid = receiptSchema.safeParse({
        sourceId,
        deliveredOn,
        invoiceReference,
        lines: lines.map((row) => ({
          ...row,
          ...(seeMoney ? {} : { purchaseCost: null }),
          usableQuantity: Number(row.usableQuantity),
          damagedQuantity: Number(row.damagedQuantity),
        })),
      });
      if (!valid.success) {
        setError(valid.error.issues.map((issue) => issue.message).join('. '));
        return;
      }
      const badPrice = Object.entries(newPrices).find(([, amount]) => amount.trim() && !validPrice(amount));
      if (badPrice) {
        setError('Enter a selling price like 2500 or 2500.50, or leave it blank to set later.');
        return;
      }
    }

    setStep(next);
  }

  async function finish() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');

    try {
      const body = {
        sourceId,
        deliveredOn,
        invoiceReference,
        lines: lines.map((row) => ({
          ...row,
          ...(seeMoney ? {} : { purchaseCost: null }),
          usableQuantity: Number(row.usableQuantity),
          damagedQuantity: Number(row.damagedQuantity),
        })),
      };

      // Reuse the submission key for an unchanged draft so a lost response cannot double-post.
      const fingerprint = JSON.stringify(body);
      const pending = JSON.parse(sessionStorage.getItem('dayari_pending_receipt') ?? 'null');
      const key = pending?.fingerprint === fingerprint ? pending.key : crypto.randomUUID();
      sessionStorage.setItem('dayari_pending_receipt', JSON.stringify({ fingerprint, key }));

      const result = await post('receipts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: fingerprint,
      });

      sessionStorage.removeItem('dayari_pending_receipt');
      // First selling prices entered beside the cost; a failure leaves the product unpriced.
      for (const [productId, amount] of Object.entries(newPrices)) {
        if (amount.trim() && priced[productId] === false) await saveFirstPrice(productId, amount.trim());
      }
      onSaved(result);
    } catch (failure) {
      setError(
        `${(failure as Error).message} Retry without changing the draft if the response was lost. Check recent receipts before starting a separate delivery.`,
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const visibleProducts = products.filter(([id, name]) =>
    `${name} ${available
      .filter((sku) => sku.productId === id)
      .map((sku) => `${sku.variantName} ${sku.fullCode}`)
      .join(' ')}`
      .toLowerCase()
      .includes(productSearch.toLowerCase()),
  );

  if (pricingSku) return <DetailsDrawer wide title={`Selling price: ${pricingSku.productName} / ${pricingSku.variantName}`} eyebrow="Receiving" closeLabel="Return to receiving" onClose={() => setPricingSku(null)}><p className="mb-4 text-sm text-grey-2">One price covers all options of this product, for every supplier. Your delivery draft is kept.</p><ProductPricing product={{id:pricingSku.productId,variants:[{id:pricingSku.variantId,name:pricingSku.variantName}]}} role={options.canSetSellingPrice ? 'ADMIN' : 'MANAGER'}/><Button type="button" variant="secondary" className="mt-4" onClick={() => setPricingSku(null)}>Back to receiving</Button></DetailsDrawer>;
  if (vendorRegistration) return <SupplierWizard catalogue={vendorRegistration} receiving allowNewLocation={options.canRegisterLocation ?? false} onClose={() => setVendorRegistration(null)} onSaved={async () => {}} onReceivingSaved={vendorSaved} />;
  if (registration) return <ProductWizard canSetPrice={options.canSetSellingPrice ?? false} catalogue={registration} receivingSourceId={sourceId} onClose={() => setRegistration(null)} onSaved={async () => {}} onReceivingSaved={registered} onConfigureSupplier={() => {}} />;

  return (
    <WizardShell
      eyebrow="Stock receiving"
      title="Receive delivery"
      subtitle="One supplier location, all delivered products. Keep usable and damaged arrivals separate."
      steps={['Supplier', 'Products', 'Quantities', 'Review']}
      step={step}
      setStep={changeStep}
      busy={busy}
      error={error}
      dirty={Boolean(supplierId || lines.length || invoiceReference)}
      onClose={onClose}
      onFinish={finish}
      finishLabel="Confirm receipt"
    >
      {step === 0 ? (
        <>
          <div className="flex items-end gap-3"><div className="min-w-0 flex-1"><Field label="Receiving supplier">
            {(id) => (
              <Select
                id={id}
                required
                label="Receiving supplier"
                placeholder="Select supplier"
                value={supplierId}
                onChange={(value) => {
                  setSupplierId(value);
                  const sources = options.suppliers.find(item => item.id === value)?.sources ?? [];
                  setSourceId(sources.length === 1 ? sources[0]!.id : '');
                  setLines([]);
                }}
                options={options.suppliers.map((item) => ({
                  value: item.id,
                  label: `${item.name} · ${item.code}`,
                }))}
              />
            )}
          </Field></div><Button variant="secondary" disabled={registering} onClick={openVendor}>Add supplier</Button></div>
          {!options.suppliers.length ? <Footnote>No suppliers yet. Use Add supplier to register the one delivering today.</Footnote> : null}

          {supplier?.sources.length === 1 ? <Footnote>Saved location: {supplier.sources[0]!.name}. Used automatically for this delivery.</Footnote> : null}
          {supplier && supplier.sources.length > 1 ? (
            <Field label="Receiving source">
              {(id) => (
                <Select
                  id={id}
                  required
                  label="Receiving source"
                  placeholder="Select source location"
                  value={sourceId}
                  onChange={(value) => {
                    setSourceId(value);
                    setLines([]);
                  }}
                  options={supplier.sources.map((item) => ({
                    value: item.id,
                    label: `${item.name} · ${item.code}`,
                  }))}
                />
              )}
            </Field>
          ) : null}

          <Footnote>
            Select the supplier once for the entire delivery. Register missing products in the next step.
          </Footnote>
        </>
      ) : null}

      {step === 1 ? (
        <>
          <SearchInput
            label="Search receiving products"
            value={productSearch}
            onChange={setProductSearch}
            placeholder="Find a product, variant or supplier code…"
          />
          <Badge tone="brand">
            {lines.length} variant line{lines.length === 1 ? '' : 's'} selected
          </Badge>
          <Button type="button" variant="secondary" disabled={registering} onClick={openRegistration}>{registering ? 'Loading catalogue…' : 'Register a new product'}</Button>
          <Footnote>Saving adds the product and its codes. Stock is only added when you confirm this delivery.</Footnote>

          <PagedItems items={visibleProducts} key={productSearch}>{pageItems => <>{pageItems.map(([productId, name]) => (
            <section key={productId} className={cn(card, 'p-4')}>
              <h4 className="font-sans text-sm font-semibold tracking-[-0.02em] text-ink">
                {name}
              </h4>
              <div className="mt-3 space-y-2.5">
                {available
                  .filter((sku) => sku.productId === productId)
                  .map((sku) => (
                    <label key={sku.id} className="flex cursor-pointer items-start gap-2.5">
                      <Checkbox
                        className="mt-0.5"
                        checked={lines.some((line) => line.skuId === sku.id)}
                        onChange={(event) =>
                          setLines((previous) =>
                            event.target.checked
                              ? [
                                  ...previous,
                                  {
                                    skuId: sku.id,
                                    usableQuantity: '0',
                                    damagedQuantity: '0',
                                    damageReason: '',
                                  },
                                ]
                              : previous.filter((line) => line.skuId !== sku.id),
                          )
                        }
                      />
                      <span className="min-w-0">
                        <span className="block font-sans text-sm tracking-[-0.02em] text-ink">
                          {sku.variantName}
                        </span>
                        <Code tone="muted" className="mt-0.5 block">
                          {sku.fullCode}
                        </Code>
                      </span>
                    </label>
                  ))}
              </div>
            </section>
          ))}</>}</PagedItems>

          {!visibleProducts.length ? (
            <Footnote>No products match that search for this source.</Footnote>
          ) : null}
        </>
      ) : null}

      {step === 2 ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Delivery date">
              {(id) => (
                <Input
                  id={id}
                  type="date"
                  required
                  min="0001-01-01"
                  max={lagosDate()}
                  value={deliveredOn}
                  onChange={(event) => setDeliveredOn(event.target.value)}
                />
              )}
            </Field>
            <Field label="Invoice reference (optional)">
              {(id) => (
                <Input
                  id={id}
                  maxLength={160}
                  value={invoiceReference}
                  onChange={(event) => setInvoice(event.target.value)}
                />
              )}
            </Field>
          </div>

          <PagedItems items={lines}>{pageItems => <>{pageItems.map((line) => {
            const index = lines.findIndex(row => row.skuId === line.skuId);
            const sku = options.skus.find((item) => item.id === line.skuId)!;

            return (
              <section key={line.skuId} className={cn(card, 'space-y-4 p-4')}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="font-sans text-sm font-semibold tracking-[-0.02em] text-ink">
                      {sku.productName} · {sku.variantName}
                    </h4>
                    <Code tone="muted" className="mt-0.5 block">
                      {sku.fullCode}
                    </Code>
                  </div>
                  <LinkButton
                    aria-label={`Remove ${sku.fullCode}`}
                    className="shrink-0 text-grey-3 hover:text-danger"
                    onClick={() =>
                      setLines((previous) => previous.filter((row) => row.skuId !== line.skuId))
                    }
                  >
                    Remove
                  </LinkButton>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <Field label="Usable quantity">
                    {(id) => (
                      <Input
                        id={id}
                        type="number"
                        min="0"
                        max="2147483647"
                        step="1"
                        required
                        aria-label={`${sku.fullCode} usable quantity`}
                        value={line.usableQuantity}
                        onChange={(event) => change(index, { usableQuantity: event.target.value })}
                      />
                    )}
                  </Field>
                  <Field label="Damaged quantity">
                    {(id) => (
                      <Input
                        id={id}
                        type="number"
                        min="0"
                        max="2147483647"
                        step="1"
                        required
                        aria-label={`${sku.fullCode} damaged quantity`}
                        value={line.damagedQuantity}
                        onChange={(event) => change(index, { damagedQuantity: event.target.value })}
                      />
                    )}
                  </Field>
                </div>

                {seeMoney ? <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Cost price per item (NGN)">{id => <Input id={id} aria-label={`${sku.fullCode} unit purchase cost (NGN)`} inputMode="decimal" placeholder="What did you pay for one item?" value={line.purchaseCost?.amount ?? ''} onChange={event => change(index, {purchaseCost:event.target.value === '' ? null : {amount:event.target.value,currency:'NGN',zeroReason:line.purchaseCost?.zeroReason ?? ''}})} />}</Field>
                  {priced[sku.productId] === false && options.canSetSellingPrice ? (
                    <Field label="Selling price per item (NGN)">{id => <Input id={id} aria-label={`${sku.productName} selling price (NGN)`} inputMode="decimal" placeholder="What will you sell one for?" value={newPrices[sku.productId] ?? ''} onChange={event => setNewPrices(current => ({ ...current, [sku.productId]: event.target.value }))} />}</Field>
                  ) : priced[sku.productId] ? (
                    <div className="self-end"><Button type="button" variant="secondary" aria-label={`Change selling price for ${sku.fullCode}`} onClick={() => setPricingSku(sku)}>{options.canSetSellingPrice ? 'Change selling price' : 'View selling price'}</Button></div>
                  ) : null}
                </div>
                <Footnote>Cost includes any items that arrived damaged. Leave it blank if you don’t know it yet{priced[sku.productId] === false ? '; the selling price covers every option of this product' : ''}.</Footnote>
                {line.purchaseCost && /^0(\.0{1,2})?$/.test(line.purchaseCost.amount) ? <Field label={`${sku.fullCode} zero-cost acquisition reason`}>{id => <Textarea id={id} required minLength={10} value={line.purchaseCost?.zeroReason ?? ''} onChange={event => change(index,{purchaseCost:{...line.purchaseCost!,zeroReason:event.target.value}})} />}</Field> : null}
                </> : null}
                {sku.sourceId !== sourceId ? <p role="alert" className="text-danger">This retained line belongs to a different vendor. Remove it or restore its vendor before confirming.</p> : null}
                {Number(line.damagedQuantity) > 0 ? (
                  <Field label="Damage explanation">
                    {(id) => (
                      <Textarea
                        id={id}
                        required
                        minLength={10}
                        maxLength={2000}
                        aria-label={`${sku.fullCode} damage explanation`}
                        placeholder="Describe the condition of the damaged arrivals"
                        value={line.damageReason}
                        onChange={(event) => change(index, { damageReason: event.target.value })}
                      />
                    )}
                  </Field>
                ) : null}
              </section>
            );
          })}</>}</PagedItems>

          <Totals
            neutral
            usable={String(usable)}
            damaged={String(damaged)}
            delivered={String(usable + damaged)}
          />
        </>
      ) : null}

      {step === 3 ? (
        <>
          {seeMoney && lines.some((line) => !line.purchaseCost) ? (
            <p role="note" aria-label="Purchase cost review" className="rounded-lg border border-black/10 bg-surface-muted px-4 py-3 text-sm text-grey-2">
              {(() => { const missing = lines.filter((line) => !line.purchaseCost).length; return `${missing === lines.length ? (missing === 1 ? 'This product has' : `All ${missing} products have`) : `${missing} of ${lines.length} products have`} no purchase cost. You can add ${missing === 1 ? 'it' : 'them'} later from Deliveries.`; })()}
            </p>
          ) : null}
          <div className={cn(card, 'p-4')}>
            <p className="font-sans text-sm tracking-[-0.02em] text-ink">
              <strong className="font-semibold">{supplier?.name}</strong> · {source?.name}
            </p>
            <p className="mt-1.5 font-sans text-sm tracking-[-0.02em] text-ink">
              Delivery date: {deliveredOn ? formatDate(deliveredOn) : ""}
            </p>
            {invoiceReference ? (
              <p className="mt-1.5 font-sans text-sm tracking-[-0.02em] text-ink">
                Invoice reference: {invoiceReference}
              </p>
            ) : null}
          </div>

          <PagedItems items={lines}>{pageItems => <>{pageItems.map((line) => {
            const sku = options.skus.find((item) => item.id === line.skuId)!;

            return (
              <div key={line.skuId} className={cn(card, 'p-4')}>
                <p className="font-sans text-sm font-semibold tracking-[-0.02em] text-ink">
                  {sku.productName} · {sku.variantName}
                </p>
                <Code className="mt-1 block">{sku.fullCode}</Code>
                <p className="mt-3 font-sans text-sm tracking-[-0.02em] text-ink">
                  Usable: {line.usableQuantity} · Damaged: {line.damagedQuantity} · Total:{' '}
                  {Number(line.usableQuantity) + Number(line.damagedQuantity)}
                  {seeMoney && line.purchaseCost ? <> · Cost NGN {line.purchaseCost.amount} per item</> : null}
                  {seeMoney && priced[sku.productId] === false && newPrices[sku.productId]?.trim() ? <> · Sells NGN {newPrices[sku.productId]!.trim()} per item</> : null}
                </p>
                {sku.sourceId !== sourceId ? <p role="alert" className="text-danger">This retained line belongs to a different vendor. Remove it or restore its vendor before confirming.</p> : null}
                {Number(line.damagedQuantity) > 0 ? (
                  <p className="mt-2 font-sans text-sm leading-[1.6] tracking-[-0.02em] text-damaged">
                    {line.damageReason}
                  </p>
                ) : null}
              </div>
            );
          })}</>}</PagedItems>

          <Totals
            neutral
            usable={String(usable)}
            damaged={String(damaged)}
            delivered={String(usable + damaged)}
          />

          <Footnote>A delivery can’t be edited after you confirm it.</Footnote>
        </>
      ) : null}
    </WizardShell>
  );
}
