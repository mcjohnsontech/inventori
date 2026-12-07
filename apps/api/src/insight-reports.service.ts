import { BadRequestException } from '@nestjs/common';
import { Prisma, type User } from '@prisma/client';
import { reportOverviewQuerySchema, type ProductionReport, type ProductionTotals, type QualityGroup, type QualityReport, type QualityTotals, type ReportPeriod, type ReportQuery, type TeamReport, type TeamRow, type TeamTotals } from '@dayari/contracts';
import { requireCapability } from './permissions.js';
import { ReportsService } from './reports.service.js';

type Tx = Prisma.TransactionClient;
const ledger = Prisma.sql`FROM "StockMovement" m JOIN "StockTransaction" t ON t.id=m."transactionId" JOIN "StockLot" l ON l.id=m."lotId" JOIN "SupplierVariantSku" s ON s.id=l."skuId"`;
const items = (condition: Prisma.Sql) => Prisma.sql`COALESCE(sum(m.quantity) FILTER(WHERE ${condition}),0)::text`;
const received = items(Prisma.sql`t.type='RECEIPT'`);
const arrivedDamaged = items(Prisma.sql`t.type='RECEIPT' AND m."toState"='D'`);
const checkedOut = items(Prisma.sql`t.type='ISSUE'`);
const finished = items(Prisma.sql`t.type='COMPLETE'`);
const reportedDamaged = items(Prisma.sql`t.type='DAMAGE'`);
const damagedAtWork = items(Prisma.sql`t.type='DAMAGE' AND m."fromState"='P'`);
const total = (rows: TeamRow[], key: 'checkedOut' | 'finished' | 'damageReported' | 'missingReasons') => rows.reduce((sum, row) => sum + BigInt(row[key]), 0n).toString();

/** Team, Production and Quality reports (owner approved 7 Dec 2026). Every method is read only. */
export class InsightReportsService extends ReportsService {
  private parse(input: unknown) {
    const parsed = reportOverviewQuerySchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues.map((issue) => issue.message).join('. '));
    const q: ReportQuery = { ...parsed.data, page: 1 };
    const shift = (value: string, days: number) => new Date(Date.parse(value + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
    const length = Math.round((Date.parse(q.to + 'T00:00:00Z') - Date.parse(q.from + 'T00:00:00Z')) / 86400000) + 1;
    const before: ReportQuery = { ...q, from: shift(q.from, -length), to: shift(q.from, -1) };
    return { q, before, dates: Array.from({ length }, (_, index) => shift(q.from, index)) };
  }
  private read<T>(input: unknown, run: (context: { tx: Tx; q: ReportQuery; before: ReportQuery; dates: string[]; period: ReportPeriod }) => Promise<T>): Promise<T> {
    const { q, before, dates } = this.parse(input);
    return this.db.$transaction(async (tx) => {
      const period = { ...(await this.freshness(tx)), from: q.from, to: q.to, previousFrom: before.from, previousTo: before.to };
      return run({ tx, q, before, dates, period });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 15000 });
  }
  /** Item counts for every date in the period, including days with no activity. */
  private async daily<T extends Record<string, string>>(tx: Tx, q: ReportQuery, dates: string[], columns: Prisma.Sql, empty: T): Promise<(T & { day: string })[]> {
    const rows = await tx.$queryRaw<(T & { day: string })[]>(Prisma.sql`SELECT (t."recordedAt" AT TIME ZONE 'Africa/Lagos')::date::text AS day,${columns} ${ledger} WHERE ${this.scope(q)} AND ${this.period(q)} GROUP BY (t."recordedAt" AT TIME ZONE 'Africa/Lagos')::date`);
    const byDay = new Map(rows.map((row) => [row.day, row]));
    return dates.map((day) => byDay.get(day) ?? { ...empty, day });
  }
  /** Period limits for records that are not stock transactions. */
  private within(column: Prisma.Sql, q: ReportQuery) {
    return Prisma.sql`${column}>=(${q.from}::date::timestamp AT TIME ZONE 'Africa/Lagos') AND ${column}<((${q.to}::date+1)::timestamp AT TIME ZONE 'Africa/Lagos')`;
  }

  /**
   * Admin only: it compares staff by name. Finished and missing reasons belong to
   * whoever checked the item out, because only Managers and Admins mark items finished.
   */
  async team(user: User, input: unknown): Promise<TeamReport> {
    requireCapability(user, 'STAFF_ADMIN');
    await this.allow(user);
    return this.read(input, async ({ tx, q, before, dates, period }) => {
      const people = (range: ReportQuery) => tx.$queryRaw<(TeamRow & { acted: boolean })[]>(Prisma.sql`
        WITH acted AS (SELECT t."actorId" AS id,count(DISTINCT t.id) FILTER(WHERE t.type='RECEIPT')::text AS deliveries,${received} AS "itemsReceived",${checkedOut} AS "checkedOut",${reportedDamaged} AS "damageReported" ${ledger} WHERE ${this.scope(q)} AND ${this.period(range)} GROUP BY t."actorId"),
        done AS (SELECT c."actorId" AS id,sum(m.quantity)::text AS finished ${ledger} JOIN "ProductionCompletionLine" line ON line.id=m."completionLineId" JOIN "CheckoutLine" cl ON cl.id=line."checkoutLineId" JOIN "Checkout" c ON c.id=cl."checkoutId" WHERE t.type='COMPLETE' AND ${this.scope(q)} AND ${this.period(range)} GROUP BY c."actorId"),
        missing AS (SELECT c."actorId" AS id,count(*)::text AS "missingReasons" FROM "CheckoutLine" cl JOIN "Checkout" c ON c.id=cl."checkoutId" JOIN "StockTransaction" t ON t.id=c."transactionId" JOIN "StockLot" l ON l.id=cl."lotId" JOIN "SupplierVariantSku" s ON s.id=l."skuId" LEFT JOIN "CheckoutReasonResolution" r ON r."checkoutLineId"=cl.id WHERE cl."reasonCode" IS NULL AND r.id IS NULL AND ${this.scope(q)} AND ${this.period(range)} GROUP BY c."actorId")
        SELECT u.id AS "userId",u.name,u.role::text AS role,u.active,acted.id IS NOT NULL AS acted,
         COALESCE(acted.deliveries,'0') AS deliveries,COALESCE(acted."itemsReceived",'0') AS "itemsReceived",COALESCE(acted."checkedOut",'0') AS "checkedOut",COALESCE(done.finished,'0') AS finished,COALESCE(acted."damageReported",'0') AS "damageReported",COALESCE(missing."missingReasons",'0') AS "missingReasons"
        FROM "User" u LEFT JOIN "ShopMembership" member ON member."userId"=u.id LEFT JOIN acted ON acted.id=u.id LEFT JOIN done ON done.id=u.id LEFT JOIN missing ON missing.id=u.id
        WHERE (member."originId"=${this.originId}::uuid AND u.active) OR acted.id IS NOT NULL OR done.id IS NOT NULL OR missing.id IS NOT NULL
        ORDER BY (acted.id IS NULL),COALESCE(acted."checkedOut",'0')::numeric DESC,u.name,u.id`);
      const totals = (rows: (TeamRow & { acted: boolean })[]): TeamTotals => ({ peopleActive: String(rows.filter((row) => row.acted).length), checkedOut: total(rows, 'checkedOut'), finished: total(rows, 'finished'), damageReported: total(rows, 'damageReported'), missingReasons: total(rows, 'missingReasons') });
      const rows = await people(q), previous = totals(await people(before));
      const days = await this.daily(tx, q, dates, Prisma.sql`${checkedOut} AS "checkedOut",${finished} AS finished,${reportedDamaged} AS damaged`, { checkedOut: '0', finished: '0', damaged: '0' });
      return { ...period, current: totals(rows), previous, days, people: rows.map(({ acted: _acted, ...row }) => row) };
    });
  }

  async production(user: User, input: unknown): Promise<ProductionReport> {
    await this.allow(user);
    return this.read(input, async ({ tx, q, before, dates, period }) => {
      const totals = async (range: ReportQuery): Promise<ProductionTotals> => {
        const [row] = await tx.$queryRaw<Omit<ProductionTotals, 'averageFinishSeconds'>[]>(Prisma.sql`SELECT ${checkedOut} AS "checkedOut",${finished} AS finished,${damagedAtWork} AS damaged ${ledger} WHERE ${this.scope(q)} AND ${this.period(range)}`);
        const [time] = await tx.$queryRaw<{ seconds: number | null }[]>(Prisma.sql`SELECT avg(extract(epoch FROM t."recordedAt"-c."acceptedAt"))::float8 AS seconds ${ledger} JOIN "ProductionCompletionLine" done ON done.id=m."completionLineId" JOIN "CheckoutLine" cl ON cl.id=done."checkoutLineId" JOIN "Checkout" c ON c.id=cl."checkoutId" WHERE t.type='COMPLETE' AND ${this.scope(q)} AND ${this.period(range)}`);
        return { ...row!, averageFinishSeconds: time!.seconds === null ? null : Math.max(0, Math.round(time!.seconds)) };
      };
      const current = await totals(q), previous = await totals(before);
      const days = await this.daily(tx, q, dates, Prisma.sql`${checkedOut} AS "checkedOut",${finished} AS finished,${damagedAtWork} AS damaged`, { checkedOut: '0', finished: '0', damaged: '0' });
      const lines = Prisma.sql`FROM "CheckoutLine" cl JOIN "Checkout" c ON c.id=cl."checkoutId" JOIN "StockTransaction" t ON t.id=c."transactionId" JOIN "StockLot" l ON l.id=cl."lotId" JOIN "SupplierVariantSku" s ON s.id=l."skuId"`;
      // What has become, by now, of the items checked out in the period. Each item lands in one group.
      const [outcomes] = await tx.$queryRaw<ProductionReport['outcomes'][]>(Prisma.sql`
        SELECT count(*) FILTER(WHERE fate='F')::text AS finished,count(*) FILTER(WHERE fate='D')::text AS damaged,count(*) FILTER(WHERE fate='P')::text AS "stillOut",count(*) FILTER(WHERE fate='X')::text AS other
        FROM (SELECT CASE WHEN EXISTS(SELECT 1 FROM "ProductionCompletionLine" done WHERE done."checkoutLineId"=cl.id) THEN 'F'
         WHEN EXISTS(SELECT 1 FROM "DamageLine" bad WHERE bad."checkoutLineId"=cl.id AND bad."fromState"='P') THEN 'D'
         WHEN EXISTS(SELECT 1 FROM "UnitState" now WHERE now."unitId"=cl."unitId" AND now.state='P' AND now."lastEventId"=cl."eventId") THEN 'P' ELSE 'X' END AS fate
         ${lines} WHERE ${this.scope(q)} AND ${this.period(q)}) x`);
      const reasons = await tx.$queryRaw<ProductionReport['reasons']>(Prisma.sql`SELECT COALESCE(r."reasonCode",cl."reasonCode") AS code,count(*)::text AS items ${lines} LEFT JOIN "CheckoutReasonResolution" fixed ON fixed."checkoutLineId"=cl.id LEFT JOIN "ReasonReconciliation" r ON r.id=fixed."reconciliationId" WHERE ${this.scope(q)} AND ${this.period(q)} GROUP BY COALESCE(r."reasonCode",cl."reasonCode") ORDER BY count(*) DESC,code`);
      // Items out right now, whatever the dates chosen.
      const out = Prisma.sql`FROM "UnitState" now JOIN "CheckoutLine" cl ON cl."eventId"=now."lastEventId" JOIN "Checkout" c ON c.id=cl."checkoutId" JOIN "StockLot" l ON l.id=cl."lotId" JOIN "SupplierVariantSku" s ON s.id=l."skuId" WHERE now.state='P' AND now."originId"=${this.originId}::uuid AND ${this.scope(q)}`;
      const age = Prisma.sql`statement_timestamp()-c."acceptedAt"`;
      const [ages] = await tx.$queryRaw<ProductionReport['outNow']['ages'][]>(Prisma.sql`SELECT count(*) FILTER(WHERE ${age}<interval '1 day')::text AS "underOneDay",count(*) FILTER(WHERE ${age}>=interval '1 day' AND ${age}<interval '3 days')::text AS "oneToThreeDays",count(*) FILTER(WHERE ${age}>=interval '3 days' AND ${age}<interval '7 days')::text AS "threeToSevenDays",count(*) FILTER(WHERE ${age}>=interval '7 days')::text AS "overSevenDays" ${out}`);
      const longest = await tx.$queryRaw<(Omit<ProductionReport['outNow']['longest'][number], 'since'> & { since: Date })[]>(Prisma.sql`
        SELECT o.*,u."unitCode",p.name AS "productName",v.name AS "variantName",holder.name AS "holderName" FROM (SELECT cl."unitId",s."productId",s."variantId",c."actorId",c."acceptedAt" AS since,cl."orderReference" ${out} ORDER BY c."acceptedAt",cl.ordinal LIMIT 10) o
        JOIN "StockUnit" u ON u.id=o."unitId" JOIN "Product" p ON p.id=o."productId" JOIN "Variant" v ON v.id=o."variantId" JOIN "User" holder ON holder.id=o."actorId" ORDER BY o.since,u."unitCode"`);
      return { ...period, current, previous, days, outcomes: outcomes!, reasons, outNow: {
        total: Object.values(ages!).reduce((sum, value) => sum + BigInt(value), 0n).toString(), ages: ages!,
        longest: longest.map((row) => ({ unitId: row.unitId, unitCode: row.unitCode, productName: row.productName, variantName: row.variantName, holderName: row.holderName, orderReference: row.orderReference, since: row.since.toISOString() })),
      } };
    });
  }

  async quality(user: User, input: unknown): Promise<QualityReport> {
    await this.allow(user);
    return this.read(input, async ({ tx, q, before, dates, period }) => {
      const counted = Prisma.sql`FROM "CountResult" r JOIN "CountAttempt" a ON a.id=r."attemptId" JOIN "CountSession" c ON c.id=a."sessionId" JOIN "StockLot" l ON l.id=c."lotId" JOIN "SupplierVariantSku" s ON s.id=l."skuId"`;
      const totals = async (range: ReportQuery): Promise<QualityTotals> => {
        const [row] = await tx.$queryRaw<Pick<QualityTotals, 'received' | 'arrivedDamaged' | 'reportedDamaged'>[]>(Prisma.sql`SELECT ${received} AS received,${arrivedDamaged} AS "arrivedDamaged",${reportedDamaged} AS "reportedDamaged" ${ledger} WHERE ${this.scope(q)} AND ${this.period(range)}`);
        // Time from damage (reported, or delivered damaged) to the first decision about it.
        const [time] = await tx.$queryRaw<{ seconds: number | null }[]>(Prisma.sql`SELECT avg(extract(epoch FROM decided-started))::float8 AS seconds FROM (SELECT DISTINCT ON (x."unitId",x."damageLineId") review."recordedAt" AS decided,COALESCE(report."recordedAt",b."acceptedAt") AS started
          FROM "DamageReviewLine" x JOIN "DamageReview" review ON review.id=x."reviewId" JOIN "StockLot" l ON l.id=x."lotId" JOIN "SupplierVariantSku" s ON s.id=l."skuId" JOIN "DeliveryBatch" b ON b.id=l."batchId" LEFT JOIN "DamageLine" bad ON bad.id=x."damageLineId" LEFT JOIN "DamageReport" report ON report.id=bad."reportId"
          WHERE ${this.scope(q)} ORDER BY x."unitId",x."damageLineId",review."recordedAt") y WHERE ${this.within(Prisma.sql`decided`, range)}`);
        const [checks] = await tx.$queryRaw<Pick<QualityTotals, 'counts' | 'countsMatched'>[]>(Prisma.sql`SELECT count(*)::text AS counts,count(*) FILTER(WHERE r.status='MATCHED')::text AS "countsMatched" ${counted} WHERE ${this.scope(q)} AND ${this.within(Prisma.sql`r."recordedAt"`, range)}`);
        return { ...row!, ...checks!, averageDecisionSeconds: time!.seconds === null ? null : Math.max(0, Math.round(time!.seconds)) };
      };
      const current = await totals(q), previous = await totals(before);
      const days = await this.daily(tx, q, dates, Prisma.sql`${arrivedDamaged} AS "arrivedDamaged",${reportedDamaged} AS "reportedDamaged"`, { arrivedDamaged: '0', reportedDamaged: '0' });
      const grouped = (id: Prisma.Sql, name: Prisma.Sql, joins: Prisma.Sql) => tx.$queryRaw<QualityGroup[]>(Prisma.sql`SELECT ${id} AS id,${name} AS name,${received} AS received,${arrivedDamaged} AS "arrivedDamaged",${reportedDamaged} AS "reportedDamaged" ${ledger} ${joins} WHERE t.type IN ('RECEIPT','DAMAGE') AND ${this.scope(q)} AND ${this.period(q)} GROUP BY ${id},${name} ORDER BY sum(m.quantity) FILTER(WHERE m."toState"='D') DESC NULLS LAST,${name},${id}`);
      const suppliers = await grouped(Prisma.sql`supplier.id`, Prisma.sql`supplier.name`, Prisma.sql`JOIN "SupplierSource" src ON src.id=l."sourceId" JOIN "Supplier" supplier ON supplier.id=src."supplierId"`);
      const products = await grouped(Prisma.sql`p.id`, Prisma.sql`p.name`, Prisma.sql`JOIN "Product" p ON p.id=s."productId"`);
      const decisions = await tx.$queryRaw<QualityReport['decisions']>(Prisma.sql`SELECT review.outcome,count(DISTINCT x."unitId")::text AS items FROM "DamageReview" review JOIN "DamageReviewLine" x ON x."reviewId"=review.id JOIN "StockLot" l ON l.id=x."lotId" JOIN "SupplierVariantSku" s ON s.id=l."skuId" WHERE ${this.scope(q)} AND ${this.within(Prisma.sql`review."recordedAt"`, q)} GROUP BY review.outcome ORDER BY count(DISTINCT x."unitId") DESC,review.outcome`);
      const counts = await tx.$queryRaw<QualityReport['counts']>(Prisma.sql`SELECT r.status,count(*)::text AS counts ${counted} WHERE ${this.scope(q)} AND ${this.within(Prisma.sql`r."recordedAt"`, q)} GROUP BY r.status ORDER BY r.status`);
      return { ...period, current, previous, days, suppliers, products, decisions, counts };
    });
  }
}
