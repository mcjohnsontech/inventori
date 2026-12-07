import { z } from 'zod';
import type { Valuation } from './financial.js';
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => value >= '0001-01-01' && Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value, 'Enter a valid business date');
const page = z.coerce.number().int().min(1).max(1000000).default(1), id = z.uuid().transform(value => value.toLowerCase());
const range = { from: date, to: date, productId: id.optional(), sourceId: id.optional(), skuId: id.optional() };
export const reportQuerySchema = z.object({ ...range, page, type: z.enum(['RECEIPT', 'ISSUE', 'DAMAGE', 'DISPOSITION', 'COMPLETE', 'RECOVERY', 'CORRECTION']).optional() }).strict().refine(value => value.to >= value.from && Date.parse(value.to + 'T00:00:00Z') - Date.parse(value.from + 'T00:00:00Z') <= 365 * 86400000, 'Choose up to 366 business dates in chronological order');
/** Reports summary (owner approved 7 Dec 2026): headline item counts, the previous period and a daily series. */
export const reportOverviewQuerySchema = z.object({ from: date, to: date, productId: id.optional(), sourceId: id.optional() }).strict().refine(value => value.to >= value.from && Date.parse(value.to + 'T00:00:00Z') - Date.parse(value.from + 'T00:00:00Z') <= 365 * 86400000, 'Choose up to 366 business dates in chronological order').refine(value => value.from >= '2000-01-01', 'Choose dates from the year 2000 onwards');
export const reportTabs = { summary: 'Summary', team: 'Team', deliveries: 'Deliveries', money: 'Money', production: 'Production', quality: 'Quality' } as const;
export type ReportTab = keyof typeof reportTabs;
export const reportExportSchema = z.object({ report: z.enum(['summary', 'team', 'deliveries', 'money', 'production', 'quality', 'full']), format: z.enum(['csv', 'pdf']) }).strict().refine(value => value.report !== 'full' || value.format === 'pdf', 'The full report is available as a PDF');
export const orderInvestigationSchema = z.object({ orderReference: z.string().trim().min(1).max(120), page }).strict();
export type ReportQuery = z.infer<typeof reportQuerySchema>;
export type ReportFreshness = {
    asOf: string;
    originSequence: string;
    timezone: 'Africa/Lagos';
    certifiedClosing: false;
};
export type OverviewCounts = { received: string; checkedOut: string; finished: string; damaged: string };
/** damaged = damaged on arrival + reported damaged later. averageFinishSeconds covers items finished in the period. */
export type OverviewTotals = OverviewCounts & { averageFinishSeconds: number | null };
export type OverviewReport = ReportFreshness & {
    from: string;
    to: string;
    previousFrom: string;
    previousTo: string;
    current: OverviewTotals;
    previous: OverviewTotals;
    /** Every business date in the period, including days with no activity. */
    days: (OverviewCounts & { day: string })[];
};
export type ReportPeriod = ReportFreshness & { from: string; to: string; previousFrom: string; previousTo: string };
/** Admin only. finished and missingReasons belong to whoever checked the item out. */
export type TeamRow = { userId: string; name: string; role: 'ADMIN' | 'MANAGER' | 'PRODUCTION'; active: boolean; deliveries: string; itemsReceived: string; checkedOut: string; finished: string; damageReported: string; missingReasons: string };
export type TeamTotals = { peopleActive: string; checkedOut: string; finished: string; damageReported: string; missingReasons: string };
export type TeamReport = ReportPeriod & { current: TeamTotals; previous: TeamTotals; days: { day: string; checkedOut: string; finished: string; damaged: string }[]; people: TeamRow[] };
export type ProductionTotals = { checkedOut: string; finished: string; damaged: string; averageFinishSeconds: number | null };
export type ProductionReport = ReportPeriod & {
    current: ProductionTotals;
    previous: ProductionTotals;
    days: { day: string; checkedOut: string; finished: string; damaged: string }[];
    /** What has become, by now, of the items checked out in the period. */
    outcomes: { finished: string; damaged: string; stillOut: string; other: string };
    reasons: { code: string | null; items: string }[];
    /** Independent of the chosen dates. */
    outNow: {
        total: string;
        ages: { underOneDay: string; oneToThreeDays: string; threeToSevenDays: string; overSevenDays: string };
        longest: { unitId: string; unitCode: string; productName: string; variantName: string; holderName: string; orderReference: string | null; since: string }[];
    };
};
export type QualityTotals = { received: string; arrivedDamaged: string; reportedDamaged: string; averageDecisionSeconds: number | null; counts: string; countsMatched: string };
export type QualityGroup = { id: string; name: string; received: string; arrivedDamaged: string; reportedDamaged: string };
export type QualityReport = ReportPeriod & {
    current: QualityTotals;
    previous: QualityTotals;
    days: { day: string; arrivedDamaged: string; reportedDamaged: string }[];
    suppliers: QualityGroup[];
    products: QualityGroup[];
    decisions: { outcome: string; items: string }[];
    counts: { status: string; counts: string }[];
};
export type DeliveryTotals = { deliveries: string; received: string; arrivedDamaged: string; suppliers: string };
export type DeliveryGroup = { id: string; name: string; deliveries: string; received: string; arrivedDamaged: string; lastReceivedAt: string };
export type DeliveriesReport = ReportPeriod & { current: DeliveryTotals; previous: DeliveryTotals; days: { day: string; received: string; arrivedDamaged: string }[]; suppliers: DeliveryGroup[]; products: DeliveryGroup[] };
/**
 * Admin only. spend covers items received in the period; the stock figures are taken at the end
 * of the period. In `previous`, spend covers the period before and the stock figures are at the
 * start of this one. Null stock figures mean no item has the prices needed.
 */
export type MoneyTotals = { received: string; costedItems: string; spend: string; stockValue: string | null; possibleProfit: string | null; damagedCost: string | null };
export type MoneyReport = ReportPeriod & {
    current: MoneyTotals;
    previous: MoneyTotals;
    days: { day: string; spendKobo: string }[];
    valuation: Valuation;
    /** Delivery lines with no cost yet, whatever the dates chosen. */
    missingCostLines: string;
    suppliers: { id: string; name: string; received: string; costedItems: string; spend: string }[];
    products: (Valuation & { id: string; name: string })[];
};
export type MovementReportRow = {
    id: string;
    transactionId: string;
    type: 'RECEIPT' | 'ISSUE' | 'DAMAGE' | 'DISPOSITION' | 'COMPLETE' | 'RECOVERY' | 'CORRECTION';
    recordedAt: string;
    originSequence: string;
    actorName: string;
    fromState: string;
    toState: string;
    quantity: string;
    lotId: string;
    lotCode: string | null;
    batchId: string;
    publicBatchCode: string;
    skuId: string;
    fullSku: string;
    productId: string;
    productCode: string | null;
    productName: string;
    variantName: string;
    supplierName: string;
    sourceName: string;
    receiptId: string | null;
    checkoutId: string | null;
    damageId: string | null;
    completionId: string | null;
    unitId: string | null;
    unitCode: string | null;
    orderReference: string | null;
};
export type MovementReport = ReportFreshness & {
    page: number;
    pageSize: number;
    total: number;
    rows: MovementReportRow[];
};
export type ReportFlows=Record<'receivedUsable'|'receivedDamaged'|'issued'|'reportedBad'|'completed'|'removed'|'recovered'|'missing',string>;
export type ReportBalance = {
    flows:ReportFlows;
    skuId: string;
    fullSku: string;
    productId: string;
    productName: string;
    variantName: string;
    states: Record<string, {
        opening: string;
        ending: string;
    }>;
};
export type PeriodReport = ReportFreshness & {
    page: number;
    pageSize: number;
    total: number;
    balances: ReportBalance[];
    days: {
        day: string;
        receipts: string;
        issues: string;
        damage: string;
        completions: string;
        dispositions: string;
    }[];
    reasons: {
        code: string;
        records: string;
        originallyMissing: string;
        classified: string;
        pending: string;
    }[];
    reviews:{outcome:string;records:string;distinctUnits:string}[];
    requests: {
        kind: 'RECOVERY' | 'CORRECTION';
        records: string;
    }[];
    basis: 'ACCEPTED_AT';
    executedRecoveryEnabled: false;
};
export type OrderInvestigation = ReportFreshness & {
    page: number;
    pageSize: number;
    total: number;
    sessions: number;
    orderReference: string;
    rows: {
        checkoutId: string;
        checkoutLineId: string;
        acceptedAt: string;
        actorName: string;
        unitId: string;
        unitCode: string;
        lotId: string;
        lotCode: string | null;
        publicBatchCode: string;
        productName: string;
        variantName: string;
        fullSku: string;
        state: string;
        originalReason: string | null;
        classifiedReason: string | null;
        missingReasonStatus: 'PENDING' | 'RESOLVED' | null;
        completionId: string | null;
    }[];
};
