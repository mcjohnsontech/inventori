import { CheckoutsService } from '../../apps/api/src/checkouts.service.js';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import request from 'supertest';
import { database } from '../../apps/api/src/database.js';
import { createApp } from '../../apps/api/src/app.js';
import { InsightReportsService } from '../../apps/api/src/insight-reports.service.js';
import { reportFile } from '../../apps/api/src/report-export.js';
import { shopToken } from './shop-fixture.js';
const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test') || !['localhost', '127.0.0.1'].includes(new URL(url).hostname))
    throw Error('Isolated fixture required');
const db = database(url), originId = randomUUID(), order = 'Reusable Report Order';
let app: Awaited<ReturnType<typeof createApp>>, admin: string, manager: string, production: string, sourceId: string, skuId: string, lotId: string, units: {
    id: string;
    unitCode: string;
}[], first: any, range: string;
const post = (path: string, body: object, key = randomUUID(), token = manager) => request(app.getHttpServer()).post('/v1/' + path).set('Authorization', 'Bearer ' + token).set('Idempotency-Key', key).send(body);
const get = (path: string, token = manager) => request(app.getHttpServer()).get('/v1/' + path).set('Authorization', 'Bearer ' + token);
beforeAll(async () => {
    await db.originNode.create({ data: { id: originId, mode: 'SHOP' } });
    app = await createApp(db, originId, 'SHOP');
    admin = await shopToken(db, app, originId);
    manager = await shopToken(db, app, originId, 'MANAGER');
    production = await shopToken(db, app, originId, 'PRODUCTION');
    const registry = await db.locationRegistry.findFirstOrThrow({ where: { code: 'LG' } });
    sourceId = (await post('catalogue/supplier-setups', { supplier: { name: 'Reports ' + originId }, location: { registryId: registry.id } }, randomUUID(), admin).expect(201)).body.source.id;
    skuId = (await post('catalogue/product-setups', { sourceId, product: { name: 'Report notebook' }, variants: [] }, randomUUID(), admin).expect(201)).body.skus[0].id;
    const receipt = (await post('receipts', { sourceId, deliveredOn: '2020-01-01', lines: [{ skuId, usableQuantity: 6, damagedQuantity: 1, damageReason: 'Damaged arriving packaging' }] }).expect(201)).body;
    lotId = receipt.lines[0].lotId;
    units = await db.stockUnit.findMany({ where: { lotId, initialState: 'U' }, select: { id: true, unitCode: true }, orderBy: { id: 'asc' } });
    first = (await post('checkouts', { reason: null, orderReference: order, lines: units.slice(0, 3).map(unit => ({ unitId: unit.id })) }, randomUUID(), production).expect(201)).body;
    await post('reason-reconciliations', { exceptionIds: [first.lines[0].exceptionId], reason: { code: 'SAMPLE' }, remarks: 'Supporting Manager classification evidence' }).expect(201);
    await post('completions', { unitIds: [units[0]!.id] }).expect(201);
    await post('damage-reports', { unitIds: [units[1]!.id], cause: 'Torn cover', description: 'The notebook cover tore during production use' }, randomUUID(), production).expect(201);
    await post('damage-reviews', { unitIds: [units[1]!.id], outcome: 'DISCARDED', note: 'Damaged item discarded after Manager review' }).expect(201);
    await post('checkouts', { reason: { code: 'INTERNAL_USE' }, orderReference: order, lines: [{ unitId: units[3]!.id }] }).expect(201);
    const initialDamaged = await db.stockUnit.findFirstOrThrow({ where: { lotId, initialState: 'D' } });
    await post('damage-reviews',{unitIds:[initialDamaged.id],outcome:'HELD',note:'Held damaged item pending separately authorized disposition'}).expect(201);
    await post('authorization-requests', { kind: 'RECOVERY', unitIds: [initialDamaged.id], reason: 'Inspect repaired incoming notebook for recovery', evidence: 'Damaged receipt evidence and repair observations retained' }).expect(201);
    const cfg = (await get('reports/config').expect(200)).body;
    range = new URLSearchParams({ from: cfg.from, to: cfg.today }).toString();
});
afterAll(async () => { vi.useRealTimers(); await app?.close(); await db.$disconnect(); });
it('reports are authorized operational reads and deny Production on every endpoint', async () => { for (const path of ['reports/config', 'reports/overview?' + range, 'reports/deliveries?' + range, 'reports/production?' + range, 'reports/quality?' + range, 'reports/movements?' + range, 'reports/summary?' + range, 'reports/orders?orderReference=' + encodeURIComponent(order)]) {
    await get(path, admin).expect(200);
    await get(path, production).expect(403);
    await request(app.getHttpServer()).get('/v1/' + path).expect(401);
} await get('reports/movements?' + range).expect(200); });
it('returns exact ledger provenance and all enabled movement types without invoice/security fields', async () => { const report = (await get('reports/movements?' + range).expect(200)).body; expect(report.timezone).toBe('Africa/Lagos'); expect(report.certifiedClosing).toBe(false); expect(new Set(report.rows.map((row: any) => row.type))).toEqual(new Set(['RECEIPT', 'ISSUE', 'COMPLETE', 'DAMAGE', 'DISPOSITION'])); const completed = report.rows.find((row: any) => row.type === 'COMPLETE'); expect(completed).toMatchObject({ fromState: 'P', toState: 'C', quantity: '1', unitId: units[0]!.id, checkoutId: first.id, orderReference: order, skuId, lotId }); expect(JSON.stringify(report)).not.toMatch(/invoiceReference|passwordHash|sessionSecret|authVersion/); const received = report.rows.find((row: any) => row.type === 'RECEIPT' && row.toState === 'U'); expect(received.unitId).toBeNull(); expect(received.quantity).toBe('6'); });
it('opening and ending quantities conserve every internal state; reasons preserve missing evidence', async () => { const report = (await get('reports/summary?' + range).expect(200)).body; expect(report.balances).toHaveLength(1);expect(report.balances[0].flows).toEqual({receivedUsable:'6',receivedDamaged:'1',issued:'4',reportedBad:'1',completed:'1',removed:'1',recovered:'0',missing:'0'});expect(report.reviews).toEqual([{outcome:'DISCARDED',records:'1',distinctUnits:'1'},{outcome:'HELD',records:'1',distinctUnits:'1'}]); const states = report.balances[0].states; for (const state of ['U', 'P', 'D', 'C', 'X'])
    expect(states[state].opening).toBe('0'); expect(Object.fromEntries(Object.entries(states).map(([state, value]: any) => [state, value.ending]))).toEqual({ U: '2', P: '2', D: '1', C: '1', X: '1' }); expect(report.reasons.find((row: any) => row.code === 'UNCLASSIFIED')).toMatchObject({ records: '2', pending: '2', classified: '0' }); expect(report.reasons.find((row: any) => row.code === 'SAMPLE')).toMatchObject({ records: '1', originallyMissing: '1', classified: '1', pending: '0' }); expect(report.requests).toEqual([{ kind: 'RECOVERY', records: '1' }]); expect(report.executedRecoveryEnabled).toBe(false); expect(report.days[0]).toMatchObject({ receipts: '1', issues: '2', damage: '1', completions: '1', dispositions: '1' }); });
it('summary counts items, fills quiet days and compares with the equally long period before', async () => {
    const report = (await get('reports/overview?' + range).expect(200)).body;
    expect(report.current).toMatchObject({ received: '7', checkedOut: '4', finished: '1', damaged: '2' });
    expect(report.current.averageFinishSeconds).toBeGreaterThanOrEqual(0);
    expect(report.previous).toEqual({ received: '0', checkedOut: '0', finished: '0', damaged: '0', averageFinishSeconds: null });
    expect(report.days).toHaveLength(30);
    expect(report.days[0]).toEqual({ day: report.from, received: '0', checkedOut: '0', finished: '0', damaged: '0' });
    expect(report.days[29]).toEqual({ day: report.to, received: '7', checkedOut: '4', finished: '1', damaged: '2' });
    const tomorrow = new Date(Date.parse(report.to + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
    const next = (await get(`reports/overview?from=${tomorrow}&to=${tomorrow}`).expect(200)).body;
    expect(next).toMatchObject({ previousFrom: report.to, previousTo: report.to, current: { received: '0', averageFinishSeconds: null }, previous: { received: '7', checkedOut: '4', finished: '1', damaged: '2' } });
    expect((await get('reports/overview?' + range + '&sourceId=' + randomUUID()).expect(200)).body.current.received).toBe('0');
    for (const query of ['from=2026-03-02&to=2026-03-01', 'from=2020-01-01&to=2026-01-01', 'from=0001-01-01&to=0001-01-02', range + '&type=ISSUE', range + '&productId=bad']) await get('reports/overview?' + query).expect(400);
});
it('team report is Admin-only and credits the person who checked the item out', async () => {
    await get('reports/team?' + range, manager).expect(403); await get('reports/team?' + range, production).expect(403); await request(app.getHttpServer()).get('/v1/reports/team?' + range).expect(401);
    const report = (await get('reports/team?' + range, admin).expect(200)).body;
    const person = (role: string) => report.people.find((row: any) => row.role === role);
    expect(report.people).toHaveLength(3);
    expect(person('PRODUCTION')).toMatchObject({ deliveries: '0', checkedOut: '3', finished: '1', damageReported: '1', missingReasons: '2' });
    expect(person('MANAGER')).toMatchObject({ deliveries: '1', itemsReceived: '7', checkedOut: '1', finished: '0', damageReported: '0', missingReasons: '0' });
    expect(person('ADMIN')).toMatchObject({ deliveries: '0', checkedOut: '0', active: true });
    expect(report.current).toEqual({ peopleActive: '2', checkedOut: '4', finished: '1', damageReported: '1', missingReasons: '2' });
    expect(report.previous).toEqual({ peopleActive: '0', checkedOut: '0', finished: '0', damageReported: '0', missingReasons: '0' });
    expect(report.days[29]).toEqual({ day: report.to, checkedOut: '4', finished: '1', damaged: '1' });
    expect(JSON.stringify(report)).not.toMatch(/@fixture|passwordHash|authVersion/);
});
it('production report places every checked-out item once and lists what is out now', async () => {
    const report = (await get('reports/production?' + range).expect(200)).body;
    expect(report.current).toMatchObject({ checkedOut: '4', finished: '1', damaged: '1' });
    expect(report.outcomes).toEqual({ finished: '1', damaged: '1', stillOut: '2', other: '0' });
    expect(report.reasons).toEqual(expect.arrayContaining([{ code: null, items: '2' }, { code: 'SAMPLE', items: '1' }, { code: 'INTERNAL_USE', items: '1' }]));
    expect(report.outNow).toMatchObject({ total: '2', ages: { underOneDay: '2', oneToThreeDays: '0', threeToSevenDays: '0', overSevenDays: '0' } });
    expect(report.outNow.longest.map((row: any) => row.unitId)).toEqual([units[2]!.id, units[3]!.id]);
    expect(report.outNow.longest[0]).toMatchObject({ unitCode: units[2]!.unitCode, productName: 'Report notebook', orderReference: order });
    const past = (await get('reports/production?from=2020-01-01&to=2020-01-01').expect(200)).body;
    expect(past).toMatchObject({ outcomes: { finished: '0', damaged: '0', stillOut: '0', other: '0' }, outNow: { total: '2' } });
    expect((await get('reports/production?' + range + '&productId=' + randomUUID()).expect(200)).body.outNow.total).toBe('0');
});
it('quality report separates arrival damage from later damage by supplier and product', async () => {
    const report = (await get('reports/quality?' + range).expect(200)).body;
    expect(report.current).toMatchObject({ received: '7', arrivedDamaged: '1', reportedDamaged: '1', counts: '0', countsMatched: '0' });
    expect(report.current.averageDecisionSeconds).toBeGreaterThanOrEqual(0);
    expect(report.previous).toEqual({ received: '0', arrivedDamaged: '0', reportedDamaged: '0', averageDecisionSeconds: null, counts: '0', countsMatched: '0' });
    expect(report.suppliers).toEqual([expect.objectContaining({ name: 'Reports ' + originId, received: '7', arrivedDamaged: '1', reportedDamaged: '1' })]);
    expect(report.products).toEqual([expect.objectContaining({ name: 'Report notebook', received: '7', arrivedDamaged: '1', reportedDamaged: '1' })]);
    expect(report.decisions).toEqual([{ outcome: 'DISCARDED', items: '1' }, { outcome: 'HELD', items: '1' }]);
    expect(report.days[29]).toEqual({ day: report.to, arrivedDamaged: '1', reportedDamaged: '1' });
    for (const path of ['production', 'quality']) for (const query of ['from=2026-03-02&to=2026-03-01', range + '&type=ISSUE', range + '&sourceId=bad']) await get(`reports/${path}?${query}`).expect(400);
});
it('deliveries report counts deliveries and items by supplier and product', async () => {
    const report = (await get('reports/deliveries?' + range).expect(200)).body;
    expect(report.current).toEqual({ deliveries: '1', received: '7', arrivedDamaged: '1', suppliers: '1' });
    expect(report.previous).toEqual({ deliveries: '0', received: '0', arrivedDamaged: '0', suppliers: '0' });
    expect(report.suppliers).toEqual([expect.objectContaining({ name: 'Reports ' + originId, deliveries: '1', received: '7', arrivedDamaged: '1' })]);
    expect(report.products).toEqual([expect.objectContaining({ name: 'Report notebook', deliveries: '1', received: '7', arrivedDamaged: '1' })]);
    expect(report.days[29]).toEqual({ day: report.to, received: '7', arrivedDamaged: '1' });
    expect(JSON.stringify(report)).not.toMatch(/amount|cost|price|NGN/i);
});
it('money report is Admin-only, admits missing costs, then values spend and stock exactly', async () => {
    await get('reports/money?' + range, manager).expect(403); await get('reports/money?' + range, production).expect(403); await request(app.getHttpServer()).get('/v1/reports/money?' + range).expect(401);
    const empty = (await get('reports/money?' + range, admin).expect(200)).body;
    expect(empty.current).toEqual({ received: '7', costedItems: '0', spend: '0.00', stockValue: null, possibleProfit: null, damagedCost: null });
    expect(empty.missingCostLines).toBe('1');
    const line = await db.receiptLine.findFirstOrThrow({ where: { lotId } }), sku = await db.supplierVariantSku.findUniqueOrThrow({ where: { id: skuId } });
    await post('financial/purchase-costs', { receiptLineId: line.id, amount: '10.55', currency: 'NGN', zeroReason: '' }, randomUUID(), admin).expect(201);
    await post('financial/product-prices', { productId: sku.productId, amount: '20.00', currency: 'NGN', reason: '', previousPriceId: null, confirmed: true }, randomUUID(), admin).expect(201);
    const report = (await get('reports/money?' + range, admin).expect(200)).body;
    // 7 received x 10.55; 2 usable left (21.10 cost, 40.00 selling); 1 damaged still held.
    expect(report.current).toEqual({ received: '7', costedItems: '7', spend: '73.85', stockValue: '21.10', possibleProfit: '18.90', damagedCost: '10.55' });
    expect(report.previous).toEqual({ received: '0', costedItems: '0', spend: '0.00', stockValue: '0.00', possibleProfit: '0.00', damagedCost: '0.00' });
    expect(report.days[29]).toEqual({ day: report.to, spendKobo: '7385' });
    expect(report.missingCostLines).toBe('0');
    expect(report.suppliers).toEqual([expect.objectContaining({ name: 'Reports ' + originId, received: '7', costedItems: '7', spend: '73.85' })]);
    expect(report.products).toEqual([expect.objectContaining({ id: sku.productId, usableUnits: '2', usableCostValue: '21.10', potentialSellingValue: '40.00', potentialGrossProfit: '18.90' })]);
    // It agrees with the existing valuation.
    expect(report.valuation).toEqual((await get('financial/report', admin).expect(200)).body.summary);
});
it('downloads follow the same roles, dates and filters as the reports on screen', async () => {
    const download = (query: string, token?: string) => get('reports/export?' + query + '&' + range, token);
    for (const query of ['report=summary&format=pdf', 'report=full&format=pdf']) { await download(query, production).expect(403); await request(app.getHttpServer()).get('/v1/reports/export?' + query + '&' + range).expect(401); }
    for (const report of ['team', 'money']) for (const format of ['csv', 'pdf']) await download(`report=${report}&format=${format}`).expect(403);
    const sheet = await download('report=deliveries&format=csv').expect(200);
    expect(sheet.headers['content-type']).toBe('text/csv; charset=utf-8'); expect(sheet.headers['content-disposition']).toMatch(/^attachment; filename="dayari-deliveries-report-\d{4}-\d\d-\d\d-to-\d{4}-\d\d-\d\d\.csv"$/);
    expect(sheet.text).toContain('Deliveries report'); expect(sheet.text).toContain('\r\nItems received,7,0\r\n'); expect(sheet.text).not.toContain('NGN');
    const filtered = await download('report=deliveries&format=csv&sourceId=' + randomUUID()).expect(200); expect(filtered.text).toContain('\r\nItems received,0,0\r\n'); expect(filtered.text).toContain('Supplier: Unknown');
    for (const report of ['summary', 'team', 'deliveries', 'money', 'production', 'quality', 'full']) { const file = await download(`report=${report}&format=pdf`, admin).expect(200).expect('Content-Type', 'application/pdf'); expect((file.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-'); }
    const service = new InsightReportsService(db, originId), titles = async (role: 'ADMIN' | 'MANAGER') => { const user = await db.user.findFirstOrThrow({ where: { role, membership: { is: { originId } } } }); return (await reportFile(service, user, { report: 'full', format: 'pdf', ...Object.fromEntries(new URLSearchParams(range)) })).file.parts.map(part => part.title); };
    expect(await titles('ADMIN')).toEqual(['Summary', 'Team', 'Deliveries', 'Money', 'Production', 'Quality']); expect(await titles('MANAGER')).toEqual(['Summary', 'Deliveries', 'Production', 'Quality']);
    for (const query of ['report=full&format=csv', 'report=other&format=pdf', 'report=summary&format=xls', 'report=summary', 'report=summary&format=csv&extra=1']) await download(query, admin).expect(400);
    await get('reports/export?report=summary&format=csv&from=2026-03-02&to=2026-03-01').expect(400);
}, 60000);
it('exact reusable Order ID finds all sessions and units; case is preserved and grouping never completes others', async () => { const report = (await get('reports/orders?orderReference=' + encodeURIComponent(order)).expect(200)).body; expect(report.total).toBe(4); expect(report.sessions).toBe(2); expect(new Set(report.rows.map((row: any) => row.unitId))).toEqual(new Set(units.slice(0, 4).map(unit => unit.id))); expect(report.rows.find((row: any) => row.unitId === units[0]!.id)).toMatchObject({ state: 'C', originalReason: null, classifiedReason: 'SAMPLE', missingReasonStatus: 'RESOLVED' }); expect(report.rows.find((row: any) => row.unitId === units[2]!.id)).toMatchObject({ state: 'P', missingReasonStatus: 'PENDING' }); expect((await get('reports/orders?orderReference=' + encodeURIComponent(order.toLowerCase())).expect(200)).body.total).toBe(0); });
it('validates filters, pagination and date bounds; foreign-origin records are excluded', async () => { for (const query of ['from=2026-02-30&to=2026-03-01', 'from=2026-03-02&to=2026-03-01', 'from=2020-01-01&to=2026-01-01', range + '&page=0', range + '&sourceId=invalid'])
    await get('reports/movements?' + query).expect(400); await get('reports/summary?' + range + '&type=ISSUE').expect(400); expect((await get('reports/movements?' + range + '&page=2').expect(200)).body.rows).toEqual([]); const foreign = randomUUID(); await db.originNode.create({ data: { id: foreign, mode: 'SHOP' } }); const other = await createApp(db, foreign, 'SHOP'); try {
    const token = await shopToken(db, other, foreign);
    const result = await request(other.getHttpServer()).get('/v1/reports/orders?orderReference=' + encodeURIComponent(order)).set('Authorization', 'Bearer ' + token).expect(200);
    expect(result.body.total).toBe(0);
}
finally {
    await other.close();
} expect((await get('reports/movements?' + range + '&sourceId=' + randomUUID()).expect(200)).body.total).toBe(0); });
it('acceptance-day uses Lagos midnight and never the backdated delivery date', async () => {
    const actor = await db.user.findUniqueOrThrow({ where: { id: first.actor.id } }), service = new CheckoutsService(db, originId, 'SHOP'), checkouts: string[] = [];
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
        for (const [index, time] of ['2026-11-09T22:59:59.000Z', '2026-11-09T23:00:00.000Z'].entries()) {
            vi.setSystemTime(new Date(time));
            const accepted = await service.create(actor, randomUUID(), { reason: { code: 'SAMPLE' }, orderReference: 'Midnight boundary', lines: [{ unitId: units[index + 4]!.id }] });
            checkouts.push(accepted.id);
        }
    }
    finally {
        vi.useRealTimers();
    }
    const before = (await get('reports/movements?from=2026-11-09&to=2026-11-09').expect(200)).body.rows, after = (await get('reports/movements?from=2026-11-10&to=2026-11-10').expect(200)).body.rows;
    expect(before.some((row: any) => row.checkoutId === checkouts[0])).toBe(true);
    expect(before.some((row: any) => row.checkoutId === checkouts[1])).toBe(false);
    expect(after.some((row: any) => row.checkoutId === checkouts[1])).toBe(true);
    expect((await get('reports/movements?from=2020-01-01&to=2020-01-01').expect(200)).body.total).toBe(0);
});
it('report reads preserve stock, unit histories, commands, audit and outbox fingerprints', async () => { const tables = ['StockUnit', 'UnitState', 'UnitEvent', 'StockBalance', 'StockMovement', 'StockTransaction', 'AuditEvent', 'OutboxEvent', 'CommandResult', 'AuthorizationRequest', 'ProductionCompletion','DamageReview','DamageReviewLine']; const capture = async () => Promise.all(tables.map(async (table) => (await db.$queryRawUnsafe<{
    hash: string;
}[]>(`SELECT md5(COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text)::text,'')) hash FROM "${table}" t WHERE ${table === 'StockBalance' ? 't."lotId" IN (SELECT id FROM "StockLot" WHERE "originId"=$1::uuid)' : table === 'StockMovement' ? 't."batchId" IN (SELECT id FROM "DeliveryBatch" WHERE "originId"=$1::uuid)' : 't."originId"=$1::uuid'}`, originId))[0]!.hash)); const before = await capture(); await get('reports/export?report=full&format=pdf&' + range, admin).expect(200); await get('reports/overview?' + range).expect(200); await get('reports/team?' + range, admin).expect(200); await get('reports/money?' + range, admin).expect(200); await get('reports/deliveries?' + range).expect(200); await get('reports/production?' + range).expect(200); await get('reports/quality?' + range).expect(200); await get('reports/summary?' + range).expect(200); await get('reports/movements?' + range).expect(200); await get('reports/orders?orderReference=' + encodeURIComponent(order)).expect(200); expect(await capture()).toEqual(before); });

it('shared parent variants retain independent supplier SKUs and source-filtered period quantities',async()=>{
 const registry=await db.locationRegistry.findFirstOrThrow({where:{code:'LG'}}),original=await db.supplierVariantSku.findUniqueOrThrow({where:{id:skuId}});
 const source=(await post('catalogue/supplier-setups',{supplier:{name:'Other report supplier '+originId},location:{registryId:registry.id}},randomUUID(),admin).expect(201)).body.source;
 const sku=(await post('catalogue/product-setups',{sourceId:source.id,product:{id:original.productId},variants:[{variantId:original.variantId,suffix:'STD'}]},randomUUID(),admin).expect(201)).body.skus[0];
 const receipt=(await post('receipts',{sourceId:source.id,deliveredOn:'2020-01-01',lines:[{skuId:sku.id,usableQuantity:2,damagedQuantity:0}]}).expect(201)).body;
 const unit=await db.stockUnit.findFirstOrThrow({where:{lotId:receipt.lines[0].lotId}});await post('checkouts',{reason:{code:'SAMPLE'},orderReference:order,lines:[{unitId:unit.id}]}).expect(201);
 const report=(await get('reports/summary?'+range+'&sourceId='+source.id).expect(200)).body;expect(report.balances).toHaveLength(1);expect(report.balances[0]).toMatchObject({skuId:sku.id,productId:original.productId,states:{U:{ending:'1'},P:{ending:'1'}}});
 const movements=(await get('reports/movements?'+range+'&sourceId='+source.id).expect(200)).body;expect(movements.rows).toHaveLength(2);expect(movements.rows.every((row:any)=>row.skuId===sku.id&&row.productId===original.productId)).toBe(true);
 expect((await get('reports/orders?orderReference='+encodeURIComponent(order)).expect(200)).body).toMatchObject({total:5,sessions:3});expect(await db.supplierVariantSku.findUniqueOrThrow({where:{id:skuId}})).toEqual(original);
});
