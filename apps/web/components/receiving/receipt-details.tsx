'use client';
import { ArrowDown01Icon, PrinterIcon } from '@hugeicons/core-free-icons';
import { useEffect, useRef, useState } from 'react';
import type { AcceptedReceipt, ProductPrices } from '@dayari/contracts';

import { api } from '../../lib/api';
import { formatDate, plural } from '../../lib/format';
import { CodesOnly, useCanSeeMoney } from '../../lib/role';
import { money } from '../financial';
import { LabelWorkspace } from '../labels/label-workspace';
import { Badge, Button, Code, Icon, LinkButton, Tabs } from '../ui';
import { DeliveryLabels } from './delivery-labels';
import { ReceivedUnits } from './received-units';

type Line = AcceptedReceipt['lines'][number];
type View = 'summary' | 'print' | 'units';

/**
 * Owner request 4 Dec 2026: one compact view. The top carries the summary (usable, damaged,
 * cost price, selling price) and a Print menu (all labels or one product); printing is a tab.
 */
export function ReceiptDetails({
  receipt,
  actorId,
  onStock,
}: {
  receipt: AcceptedReceipt;
  actorId?: string;
  onStock?: (productId: string) => void;
}) {
  const seeMoney = useCanSeeMoney();
  const [view, setView] = useState<View>('summary');
  const [printScope, setPrintScope] = useState('');
  const prices = useSellingPrices(seeMoney ? receipt.lines : []);
  const serialized = Boolean(receipt.serialization && actorId);
  const single = receipt.lines.length === 1 ? receipt.lines[0]! : null;

  const priceOf = (line: Line) => (line.variantId ? prices[line.variantId] ?? null : null);
  const known = receipt.lines.filter((line) => line.purchaseCost);
  const costTotal = known.reduce((sum, line) => sum + Number(line.purchaseCost!.amount) * Number(line.totalQuantity), 0);
  const priced = receipt.lines.filter((line) => priceOf(line) !== null);
  const sellingTotal = priced.reduce((sum, line) => sum + Number(priceOf(line)) * Number(line.usableQuantity), 0);

  function print(scope: string) {
    setPrintScope(scope);
    setView('print');
  }

  return (
    <section aria-label="Accepted receipt" className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-sans text-xl font-semibold tracking-[-0.03em] text-ink">{receipt.batch.publicCode}</h2>
            <Badge tone="usable">Accepted</Badge>
          </div>
          <p className="mt-1 text-sm text-grey-2">
            {receipt.batch.supplierName} · {receipt.batch.sourceName} · Delivered {formatDate(receipt.batch.deliveredOn)}
            {receipt.batch.invoiceReference ? <> · Invoice {receipt.batch.invoiceReference}</> : null}
          </p>
        </div>
        <PrintMenu lines={receipt.lines} perProduct={serialized} onPrint={print} />
      </header>

      <dl aria-label="Delivery summary" className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-black/[0.07] bg-black/[0.07] sm:grid-cols-4">
        <Figure label="Usable" value={receipt.totals.usable} tone="usable" />
        <Figure label="Damaged" value={receipt.totals.damaged} tone="damaged" />
        {seeMoney ? (
          <>
            <Figure
              label="Cost price"
              value={single ? (single.purchaseCost ? money(single.purchaseCost.amount) : 'Not added') : known.length ? money(costTotal.toFixed(2)) : 'Not added'}
              hint={single ? (single.purchaseCost ? 'per item' : 'Add it under Needing a cost') : `total · ${known.length} of ${receipt.lines.length} products costed`}
            />
            <Figure
              label="Selling price"
              value={single ? (priceOf(single) !== null ? money(priceOf(single)) : 'Not set') : priced.length ? money(sellingTotal.toFixed(2)) : 'Not set'}
              hint={single ? (priceOf(single) !== null ? 'per item' : 'Set it on the product') : `usable stock · ${priced.length} of ${receipt.lines.length} priced`}
            />
          </>
        ) : null}
      </dl>

      <Tabs
        label="Receipt views"
        value={view}
        onChange={setView}
        tabs={[
          { value: 'summary', label: 'Products' },
          { value: 'print', label: 'Print labels' },
          ...(receipt.serialization ? [{ value: 'units' as const, label: 'Item codes' }] : []),
        ]}
      />

      {view === 'summary' ? (
        <ul aria-label="Delivered products" className="divide-y divide-black/[0.06] border-y border-black/[0.06]">
          {receipt.lines.map((line) => (
            <li key={line.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
              <div className="min-w-0">
                {onStock ? (
                  <LinkButton className="font-medium" onClick={() => onStock(line.productId)}>{line.productName} · {line.variantName}</LinkButton>
                ) : (
                  <p className="font-medium text-ink">{line.productName} · {line.variantName}</p>
                )}
                <CodesOnly><Code tone="muted" className="block text-xs">{line.fullCode}{line.lotCode ? ` · Lot ${line.lotCode}` : ''}</Code></CodesOnly>
                {line.damageReason ? <p className="mt-0.5 text-xs text-damaged">{line.damageReason}</p> : null}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge tone="usable">{line.usableQuantity} usable</Badge>
                {Number(line.damagedQuantity) ? <Badge tone="damaged">{line.damagedQuantity} damaged</Badge> : null}
                {seeMoney && !single ? (
                  <span className="text-xs text-grey-2">
                    Cost {line.purchaseCost ? money(line.purchaseCost.amount) : 'not added'} · Sells {priceOf(line) !== null ? money(priceOf(line)) : 'not set'}
                  </span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {view === 'print' ? (
        serialized ? (
          <DeliveryLabels key={printScope} receipt={receipt} receiptLineId={printScope} actorId={actorId!} onScope={setPrintScope} />
        ) : (
          <LabelWorkspace receiptId={receipt.id} compact />
        )
      ) : null}

      {view === 'units' && receipt.serialization ? <ReceivedUnits key={receipt.id} receiptId={receipt.id} /> : null}
    </section>
  );
}

function Figure({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'usable' | 'damaged' }) {
  return (
    <div className="min-w-0 bg-white px-4 py-3">
      <dt className="text-xs text-grey-2">{label}</dt>
      <dd className={`mt-1 break-words font-sans text-lg font-semibold tracking-[-0.02em] ${tone === 'usable' ? 'text-usable' : tone === 'damaged' ? 'text-damaged' : 'text-ink'}`}>{value}</dd>
      {hint ? <dd className="text-xs text-grey-3">{hint}</dd> : null}
    </div>
  );
}

/** "Print labels" button with a menu: every label, or one product's labels. */
function PrintMenu({ lines, perProduct, onPrint }: { lines: Line[]; perProduct: boolean; onPrint: (scope: string) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  if (!perProduct || lines.length < 2) return <Button onClick={() => onPrint('')}><Icon icon={PrinterIcon} size={16} />Print labels</Button>;
  const choose = (scope: string) => { setOpen(false); onPrint(scope); };
  return (
    <div ref={root} className="relative">
      <Button aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Icon icon={PrinterIcon} size={16} />Print labels<Icon icon={ArrowDown01Icon} size={14} />
      </Button>
      {open ? (
        <div role="menu" aria-label="Print labels for" className="absolute right-0 z-20 mt-2 w-72 overflow-hidden rounded-xl border border-black/10 bg-white py-1 shadow-lg">
          <button type="button" role="menuitem" className="block w-full px-4 py-2.5 text-left text-sm font-semibold hover:bg-surface-muted" onClick={() => choose('')}>
            All products ({plural(lines.reduce((sum, line) => sum + Number(line.totalQuantity), 0), 'item')})
          </button>
          <div className="border-t border-black/[0.06]" />
          {lines.map((line) => (
            <button key={line.id} type="button" role="menuitem" className="block w-full px-4 py-2 text-left text-sm hover:bg-surface-muted" onClick={() => choose(line.id)}>
              {line.productName} · {line.variantName} <span className="text-grey-2">({line.totalQuantity})</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Effective selling price per variant (own price, else product price). Admin only. */
function useSellingPrices(lines: Line[]): Record<string, string | null> {
  const [prices, setPrices] = useState<Record<string, string | null>>({});
  const products = [...new Set(lines.map((line) => line.productId))].sort().join(',');
  useEffect(() => {
    if (!products) return;
    let live = true;
    Promise.all(products.split(',').map((id) => api<ProductPrices>(`financial/products/${id}/prices`).catch(() => null))).then((rows) => {
      if (!live) return;
      const next: Record<string, string | null> = {};
      for (const row of rows) for (const variant of row?.variants ?? []) next[variant.variantId] = variant.effectivePrice;
      setPrices(next);
    });
    return () => { live = false; };
  }, [products]);
  return prices;
}
