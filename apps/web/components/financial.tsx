'use client';
import { formatDateTime, formatDate } from '../lib/format';
import { useRef, useState } from 'react';
import { fromKobo, toKobo, valueInventory, can, type Role, type FinancialReport, type FinancialLot, type PricePoint, type ProductPrices, type Valuation } from '@dayari/contracts';
import { api, useApiRead } from '../lib/api';
import { Button, Panel, Field, Input, Textarea, ErrorNotice, DetailSkeleton, EmptyState, DataTable, Disclosure, Select } from './ui';
import { PagedItems } from './ui/paged-items';
export function money(value:string|null){if(value===null)return 'Unknown';const [whole,fraction]=fromKobo(toKobo(value)).split('.');return `NGN ${whole!.replace(/\B(?=(\d{3})+(?!\d))/g,',')}.${fraction??'00'}`;}
function Metrics({value:v}:{value:Valuation}){
 const usable=Number(v.usableUnits),missingCost=Number(v.unknownCostUnits),missingPrice=usable-Number(v.pricedUsableUnits);
 const shown=(text:string)=>text==='Unknown'?'Not enough data':text;
 const gaps=[missingCost>0?`${missingCost} of ${usable} usable items have no cost price`:'',missingPrice>0?`${missingPrice} have no selling price`:''].filter(Boolean);
 return <>{gaps.length?<div role="status" className="mb-4 rounded-xl border border-damaged/20 bg-damaged-tint px-4 py-3.5 text-sm leading-6 text-damaged"><strong className="font-semibold">These figures are incomplete.</strong> {gaps.join(' and ')}. Each figure only counts items that have the price it needs. Admins add missing cost prices in Deliveries under “Needing a cost”; selling prices are set on each product in Products.</div>:null}
 <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Financial metrics">{[
 ['Cost of usable stock',shown(money(v.usableCostValue)),`${v.knownCostUnits} of ${usable} items have a cost price`],['Selling price of usable stock',shown(money(v.potentialSellingValue)),`${v.pricedUsableUnits} of ${usable} items have a selling price`],['Expected profit if all sold',shown(money(v.potentialGrossProfit)),`Based on ${v.profitCoveredUnits} items · before expenses`],['Expected profit margin',v.potentialGrossMargin===null?'Not enough data':v.potentialGrossMargin+'%',`Based on ${v.profitCoveredUnits} items`],['Cost of damaged stock',shown(money(v.damagedCostExposure)),`${v.knownDamagedCostUnits} of ${Number(v.knownDamagedCostUnits)+Number(v.unknownDamagedCostUnits)} damaged items have a cost price`],['Items with a cost price',`${v.knownCostUnits} known / ${v.unknownCostUnits} unknown units`,'Cost price per delivery, entered by an Admin'],
 ].map(([label,value,hint])=><div key={label} className="surface min-w-0 p-4"><span className="block text-xs text-grey-2">{label}</span><strong className={'mt-2 block break-words text-lg '+(value==='Not enough data'?'text-grey-3':'text-ink')}>{value}</strong><span className="mt-1 block text-xs text-grey-3">{hint}</span></div>)}</div><p className="mt-3 text-xs leading-6 text-grey-2">Expected profit is before expenses. It isn’t money received yet.</p></>;}
export function FinancialSummary({productId,lotId,revision=0}:{productId?:string;lotId?:string;revision?:number}){
 const scope=new URLSearchParams({...productId?{productId}:{},...lotId?{lotId}:{}});
 const read=useApiRead<FinancialReport>(`financial/report?${scope}`);
 // Revision is used by the parent as a React key, preserving the same report semantics.
 void revision;
 return <Panel title={lotId?'Stock valuation':'Stock value'} action={lotId?<Button variant="secondary" size="compact" onClick={read.refresh}>Refresh valuation</Button>:undefined}>{read.loading?<DetailSkeleton/>:read.error?<ErrorNotice message={read.error} onRetry={read.refresh}/>:read.data?<><Metrics value={read.data.summary}/><p className="mt-1 text-xs text-grey-3">As of {formatDateTime(read.data.asOf)}.</p>{lotId?read.data.lots.map(l=><p key={l.lotId} className="mt-3 text-sm">Cost per item: {money(l.unitCost)}{l.costEnteredLater?' (added after delivery)':''}. {l.zeroReason} Selling price: {money(l.sellingPrice)}{l.priceSource==='VARIANT'?' (this option’s own price)':l.priceSource==='PRODUCT'?' (product price)':''}.</p>):null}</>:null}</Panel>;
}
/**
 * Review-then-confirm price form; idempotent retry via a remembered key.
 * Owner decision 4 Dec 2026: a first price needs only the amount; changing or removing needs a reason.
 */
function PriceForm({label,current,first,path,buildBody,storageKey,removal,onSaved,onCancel}:{label:string;current:string|null;first:boolean;path:string;buildBody:(amount:string,reason:string)=>object;storageKey:string;removal?:boolean;onSaved:()=>void;onCancel?:()=>void}){
 const [amount,setAmount]=useState(''),[reason,setReason]=useState(''),[review,setReview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');const lock=useRef(false);
 const needsReason=!first||Boolean(removal);
 const valid=(removal||/^(0|[1-9]\d{0,13})(\.\d{1,2})?$/.test(amount))&&(!needsReason||reason.trim().length>=10);
 async function save(){if(lock.current)return;lock.current=true;setBusy(true);setError('');try{
  const fingerprint=JSON.stringify(buildBody(amount,needsReason?reason.trim():'')),prior=JSON.parse(sessionStorage.getItem(storageKey)??'null'),key=prior?.fingerprint===fingerprint?prior.key:crypto.randomUUID();sessionStorage.setItem(storageKey,JSON.stringify({key,fingerprint}));
  await api(path,{method:'POST',headers:{'Idempotency-Key':key},body:fingerprint});sessionStorage.removeItem(storageKey);setAmount('');setReason('');setReview(false);onSaved();
 }catch(e){setError(e instanceof Error?e.message:'The price could not be saved. Try again.');}finally{setBusy(false);lock.current=false;}}
 if(review)return <div className="space-y-3 rounded-lg bg-surface-muted p-4">{error?<ErrorNotice message={error}/>:null}<p>{removal?<>Remove this option’s own price of <strong>{money(current)}</strong>? It will use the product price again.</>:first?<>Set {label.toLowerCase()} to <strong>{money(amount)}</strong> per item?</>:<>Change {label.toLowerCase()} from {money(current)} to <strong>{money(amount)}</strong> per item?</>}</p>{needsReason?<p className="break-words text-sm">Reason: {reason}</p>:null}<div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={save}>{busy?'Saving…':removal?'Confirm removal':'Confirm selling price'}</Button><Button variant="secondary" disabled={busy} onClick={()=>setReview(false)}>Back</Button></div></div>;
 return <form className="space-y-3 rounded-lg bg-surface-muted p-4" onSubmit={event=>{event.preventDefault();if(valid){setError('');setReview(true);}else setError(removal?'Give a reason of at least 10 characters.':needsReason?'Enter a price like 2500 or 2500.50, and a reason of at least 10 characters.':'Enter a price like 2500 or 2500.50.');}}>
  {error?<ErrorNotice message={error}/>:null}
  {removal?null:<Field label={first?`${label} (NGN)`:`New ${label.toLowerCase()} (NGN)`}>{id=><Input id={id} required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/>}</Field>}
  {needsReason?<Field label={`Reason for ${removal?'removing':'changing'} the price`} hint="At least 10 characters.">{id=><Textarea id={id} required minLength={10} maxLength={2000} rows={2} value={reason} onChange={e=>setReason(e.target.value)}/>}</Field>:null}
  <div className="flex flex-wrap gap-2"><Button type="submit">{removal?'Review removal':first?'Review price':'Review new price'}</Button>{onCancel?<Button variant="secondary" onClick={onCancel}>Cancel</Button>:null}</div>
 </form>;
}
/**
 * Owner decisions 26 Nov 2026: one selling price per product covers all its options. An
 * option may have its own price, which stays until an Admin removes it.
 * 4 Dec 2026: prices show as values with a button; the form opens only when asked for.
 */
export function ProductPricing({product,role}:{product:{id:string;name?:string;variants:{id:string;name:string}[]};role:Role}){
 const prices=useApiRead<ProductPrices>(`financial/products/${product.id}/prices`),history=useApiRead<FinancialReport>(`financial/report?productId=${product.id}`);
 const [editing,setEditing]=useState<{target:'product'|string;mode:'set'|'remove'}|null>(null);
 const canWrite=can(role,'SELLING_PRICE_WRITE');
 const refresh=()=>{setEditing(null);prices.refresh();history.refresh();};
 const data=prices.data;
 if(prices.loading)return <DetailSkeleton/>;
 if(prices.error)return <ErrorNotice message={prices.error} onRetry={prices.refresh}/>;
 if(!data)return null;
 const productPrice=data.productPrice;
 return <div className="space-y-4">
  <section aria-label="Product selling price" className="space-y-3">
   <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs text-grey-2">Product price · all options</p><p className="text-xl font-semibold text-ink">{productPrice?money(productPrice.amount):<span className="text-base font-medium text-grey-2">Not set yet</span>}</p></div>
    {canWrite&&editing?.target!=='product'?<Button variant={productPrice?'secondary':'primary'} size="compact" onClick={()=>setEditing({target:'product',mode:'set'})}>{productPrice?'Change price':'Set price'}</Button>:null}</div>
   {canWrite&&editing?.target==='product'?<PriceForm key={productPrice?.id??'none'} label="Product price" first={!productPrice} current={productPrice?.amount??null} path="financial/product-prices" storageKey={`dayari_product_price_${product.id}`} buildBody={(amount,reason)=>({productId:product.id,amount,currency:'NGN',reason,previousPriceId:productPrice?.id??null,confirmed:true})} onSaved={refresh} onCancel={()=>setEditing(null)}/>:null}
  </section>
  {data.variants.length?<section aria-label="Option prices" className="space-y-1 border-t border-black/[0.06] pt-3">
   <p className="text-xs text-grey-2">Options use the product price unless they have their own.</p>
   <ul className="divide-y divide-black/[0.06]">{data.variants.map(v=><li key={v.variantId} className="space-y-2 py-2.5">
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="min-w-0 text-sm"><span className="font-medium">{v.name}</span> · <span className="text-grey-2">{v.ownPrice!==null?<>own price <strong className="text-ink">{money(v.ownPrice)}</strong></>:v.effectivePrice!==null?<>{money(v.effectivePrice)}</>:'no price'}</span></p>
     {canWrite&&editing?.target!==v.variantId?<div className="flex flex-wrap gap-1"><Button variant="ghost" size="compact" onClick={()=>setEditing({target:v.variantId,mode:'set'})}>{v.ownPrice!==null?'Change own price':'Set own price'}</Button>{v.ownPrice!==null?<Button variant="ghost" size="compact" onClick={()=>setEditing({target:v.variantId,mode:'remove'})}>Remove own price</Button>:null}</div>:null}</div>
    {canWrite&&editing?.target===v.variantId?<PriceForm label={`Own price for ${v.name}`} first={v.latestRowId===null} current={v.ownPrice} removal={editing.mode==='remove'} path="financial/selling-prices" storageKey={`dayari_price_${v.variantId}_${editing.mode}`} buildBody={(amount,reason)=>({variantId:v.variantId,amount:editing.mode==='remove'?null:amount,currency:'NGN',reason,previousPriceId:v.latestRowId,confirmed:true})} onSaved={refresh} onCancel={()=>setEditing(null)}/>:null}
   </li>)}</ul>
  </section>:null}
  <Disclosure summary="Price history">{history.loading?<DetailSkeleton rows={2}/>:history.error?<ErrorNotice message={history.error} onRetry={history.refresh}/>:<PriceHistory rows={history.data?.priceHistory??[]}/>}</Disclosure>
 </div>;
}
function priceLabel(r:PricePoint){return r.scope==='PRODUCT'?'All options (product price)':r.variantName??'';}
function PriceHistory({rows}:{rows:PricePoint[]}){return <PagedItems items={rows}>{items=><DataTable label="Selling-price history" mobileStack rows={[...items]} rowKey={r=>r.id} emptyMessage="No selling prices recorded" columns={[{key:'variant',label:'Applies to',cell:r=><>{r.productName} / {priceLabel(r)}</>},{key:'amount',label:'Selling price',cell:r=>r.amount===null?'Own price removed':money(r.amount)},{key:'date',label:'Recorded',cell:r=>formatDateTime(r.recordedAt)},{key:'reason',label:'Details',cell:r=><>{r.reason} / {r.actorName}</>}]}/>}</PagedItems>;}
function GroupValues({lots,group,onSelect}:{lots:FinancialLot[];group:'product'|'variant'|'supplier';onSelect:(id:string)=>void}){
 const groups=new Map<string,{id:string;name:string;lots:FinancialLot[]}>();for(const lot of lots){const id=group==='product'?lot.productId:group==='variant'?lot.variantId:lot.supplierId;const name=group==='product'?lot.productName:group==='variant'?`${lot.productName} / ${lot.variantName}`:lot.supplierName;const row=groups.get(id)??{id,name,lots:[]};row.lots.push(lot);groups.set(id,row);}
 return <PagedItems items={[...groups.values()]}>{items=><DataTable label={`${group} valuation`} mobileStack rows={items.map(r=>({...r,v:valueInventory(r.lots)}))} rowKey={r=>r.id} emptyMessage="No stock in this scope" columns={[{key:'name',label:group,cell:r=><button className="text-brand underline" onClick={()=>onSelect(r.id)}>{r.name}</button>},{key:'units',label:'Usable',cell:r=>r.v.usableUnits},{key:'cost',label:'Cost of usable stock (known)',cell:r=>money(r.v.usableCostValue)},{key:'selling',label:'Selling value',cell:r=>money(r.v.potentialSellingValue)},{key:'damage',label:'Cost of damaged stock',cell:r=>money(r.v.damagedCostExposure)},{key:'coverage',label:'Items without a cost price',cell:r=>r.v.unknownCostUnits}]}/>}</PagedItems>;
}
// Bars are actual evidence points, not reconstructed historical inventory valuations.
function EvidenceChart({title,points}:{title:string;points:{id:string;label:string;amount:string}[]}){
 const max=points.reduce((m,p)=>toKobo(p.amount)>m?toKobo(p.amount):m,0n);
 return <section aria-label={title} className="space-y-2"><h3 className="font-semibold">{title}</h3>{!points.length?<p className="text-sm text-grey-2">No price records in this period.</p>:<PagedItems items={points}>{items=><ol className="space-y-3">{items.map(p=><li key={p.id}><p className="break-words text-xs">{p.label} / {money(p.amount)}</p><div className="mt-1 h-2 bg-black/5"><div className="h-2 bg-brand" style={{width:`${max?toKobo(p.amount)*10000n/max/100n:0n}%`}}/></div></li>)}</ol>}</PagedItems>}</section>;
}
export function FinancialReports({catalogue}:{catalogue:{products:{id:string;name:string}[];suppliers:{id:string;name:string}[]}}){
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[productId,setProduct]=useState(''),[variantId,setVariant]=useState(''),[supplierId,setSupplier]=useState(''),[lotId,setLot]=useState(''),[filters,setFilters]=useState('');
 const read=useApiRead<FinancialReport>(`financial/report?${filters}`);
 function apply(overrides:Record<string,string>={}){const next={from,to,productId,variantId,supplierId,lotId,...overrides};setFilters(new URLSearchParams(Object.fromEntries(Object.entries(next).filter(([,v])=>v))).toString());if(!Object.keys(overrides).length)read.refresh();}
 return <div className="space-y-5"><Panel title="Financial report filters"><form className="grid gap-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();apply();}}><Field label="From">{id=><Input id={id} type="date" value={from} onChange={e=>setFrom(e.target.value)}/>}</Field><Field label="To">{id=><Input id={id} type="date" value={to} onChange={e=>setTo(e.target.value)}/>}</Field><Field label="Product">{id=><Select id={id} label="Product" value={productId||'ALL'} onChange={v=>{setProduct(v==='ALL'?'':v);setVariant('');setLot('');}} options={[{value:'ALL',label:'All products'},...catalogue.products.map(p=>({value:p.id,label:p.name}))]}/>}</Field><Field label="Supplier">{id=><Select id={id} label="Supplier" value={supplierId||'ALL'} onChange={v=>{setSupplier(v==='ALL'?'':v);setLot('');}} options={[{value:'ALL',label:'All suppliers'},...catalogue.suppliers.map(s=>({value:s.id,label:s.name}))]}/>}</Field><div className="flex flex-wrap gap-2"><Button type="submit">Apply financial filters</Button><Button variant="secondary" onClick={()=>{setFrom('');setTo('');setProduct('');setVariant('');setSupplier('');setLot('');setFilters('');read.refresh();}}>Clear financial filters</Button></div></form><p className="mt-3 text-xs text-grey-2">Figures are as of the To date, or today if it's blank. The From date only filters purchase and price records; it doesn't remove stock you already had. Dates use Lagos time.</p></Panel>
 {read.loading?<DetailSkeleton/>:read.error?<ErrorNotice message={read.error} onRetry={read.refresh}/>:read.data?<><Panel title="Financial valuation"><Metrics value={read.data.summary}/><p className="mt-3 text-xs">Inventory cutoff: {formatDateTime(read.data.cutoff)}</p></Panel>
 <Panel title="Product-level valuation"><GroupValues lots={read.data.lots} group="product" onSelect={id=>{setProduct(id);setVariant('');setLot('');apply({productId:id,variantId:'',lotId:''});}}/></Panel>
 <Panel title="Variant-level valuation"><GroupValues lots={read.data.lots} group="variant" onSelect={id=>{setVariant(id);setLot('');apply({variantId:id,lotId:''});}}/></Panel>
 <Panel title="Supplier cost breakdown"><GroupValues lots={read.data.lots} group="supplier" onSelect={id=>{setSupplier(id);setLot('');apply({supplierId:id,lotId:''});}}/></Panel>
 <Panel title="Purchase cost by lot"><PagedItems items={read.data.lots}>{items=><DataTable label="Cost by lot" mobileStack rows={[...items]} rowKey={r=>r.lotId} emptyMessage="No received lots" columns={[{key:'lot',label:'Lot / variant',cell:r=><button className="text-brand underline" onClick={()=>{setLot(r.lotId);apply({lotId:r.lotId});}}>{r.lotCode??r.batchCode} / {r.productName} / {r.variantName}</button>},{key:'supplier',label:'Supplier / supplier code',cell:r=><>{r.supplierName} / {r.fullCode}</>},{key:'cost',label:'Original unit cost',cell:r=><>{money(r.unitCost)}{r.zeroReason?<span className="block">{r.zeroReason}</span>:null}</>},{key:'units',label:'Available / damaged',cell:r=>`${r.usable} / ${r.damaged}`}]}/>}</PagedItems></Panel>
 <Panel title="Historical purchase costs"><PagedItems items={read.data.purchaseHistory}>{items=><DataTable label="Purchase cost history" mobileStack rows={[...items]} rowKey={r=>r.receiptLineId} emptyMessage="No receipts accepted in this period" columns={[{key:'item',label:'Delivery',cell:r=><>{r.productName} / {r.variantName} / {r.supplierName}<span className="block">{r.batchCode} / {r.lotCode??r.lotId}</span></>},{key:'cost',label:'Unit cost',cell:r=>money(r.unitCost)},{key:'qty',label:'Items received',cell:r=>r.receivedQuantity},{key:'date',label:'Received',cell:r=>formatDateTime(r.acceptedAt)}]}/>}</PagedItems></Panel>
 <Panel title="Selling-price history"><PriceHistory rows={read.data.priceHistory}/></Panel>
 <Panel title="Price history"><p className="mb-4 text-xs text-grey-2">Actual receipt costs and recorded selling-price changes. No interpolated prices or historical inventory-value estimates.</p><div className="grid gap-6 lg:grid-cols-2"><EvidenceChart title="Purchase unit-cost observations" points={read.data.purchaseHistory.filter(r=>r.unitCost!==null).map(r=>({id:r.receiptLineId,label:`${formatDate(r.acceptedAt)} / ${r.productName} / ${r.variantName} / ${r.supplierName}`,amount:r.unitCost!}))}/><EvidenceChart title="Recorded selling-price changes" points={read.data.priceHistory.filter(r=>r.amount!==null).map(r=>({id:r.id,label:`${formatDate(r.recordedAt)} / ${r.productName} / ${priceLabel(r)}`,amount:r.amount!}))}/></div></Panel></>:<EmptyState title="No values yet">Receive a delivery with unit costs to see stock value.</EmptyState>}</div>;
}
