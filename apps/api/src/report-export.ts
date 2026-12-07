import { BadRequestException } from '@nestjs/common';
import type { User } from '@prisma/client';
import { average, can, checkoutReasonLabels, countStatusNames, damageOutcomeNames, duration, elapsed, rate, reportExportSchema, reportOverviewQuerySchema, reportTabs, whole, type ReportTab } from '@dayari/contracts';
import type { InsightReportsService } from './insight-reports.service.js';
import { requireCapability } from './permissions.js';
import { csv } from './report-csv.js';
import { reportPdf } from './report-pdf.js';

/** CSV keeps plain numbers for spreadsheets; PDF gets the readable form. */
export type Cell = { csv: string; pdf: string; number?: boolean };
export type Table = { kind: 'table'; title: string; note?: string; columns: string[]; rows: Cell[][]; empty: string };
export type Chart = { kind: 'chart'; title: string; unit: string; days: { day: string; values: string[] }[]; series: { label: string; color: string; dash?: number[] }[]; money?: boolean };
export type ReportPart = { title: string; sections: (Table | Chart)[]; note?: string };
export type ReportFile = { title: string; period: string; filters: string[]; updated: string; parts: ReportPart[] };

const lagos = (value: string, time = false) => new Date(value).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}) });
const text = (value: string | null): Cell => ({ csv: value ?? '', pdf: value ?? '—' });
const shown = (value: string): Cell => ({ csv: value === '—' ? '' : value, pdf: value, number: true });
const num = (value: string): Cell => ({ csv: value, pdf: whole(value), number: true });
const ngn = (value: string | null): Cell => {
  if (value === null) return { csv: '', pdf: '—', number: true };
  const [whole_, fraction = '00'] = value.split('.');
  return { csv: value, pdf: `${whole_!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`, number: true };
};
const mean = (total: string, count: string): Cell => ({ csv: count === '0' ? '' : String(Number((Number(total) / Number(count)).toFixed(1))), pdf: average(total, count), number: true });
const styles = { green: { color: '#1b7f4c' }, blue: { color: '#2a78d6', dash: [8, 4] }, purple: { color: '#8e44ad', dash: [2, 4] }, amber: { color: '#c98500', dash: [10, 4, 2, 4] } };
const headline = (rows: [string, Cell, Cell][], title = 'Headline figures', columns = ['Measure', 'This period', 'Previous period']): Table => ({ kind: 'table', title, columns, rows: rows.map(([name, now, before]) => [text(name), now, before]), empty: '' });
const table = (title: string, columns: string[], rows: Cell[][], empty: string, note?: string): Table => ({ kind: 'table', title, columns, rows, empty, ...(note ? { note } : {}) });
function chart<K extends string>(title: string, days: ({ day: string } & Record<K, string>)[], series: { key: K; label: string; style: keyof typeof styles }[], money = false): Chart {
  return { kind: 'chart', title, unit: money ? 'NGN per day' : 'Items per day', days: days.map((row) => ({ day: row.day, values: series.map((line) => row[line.key]) })), series: series.map((line) => ({ label: line.label, ...styles[line.style] })), ...(money ? { money } : {}) };
}
const reason = (code: string | null) => (code === null ? 'No reason given' : code in checkoutReasonLabels ? checkoutReasonLabels[code as keyof typeof checkoutReasonLabels] : code);
const role = (value: string) => (value === 'ADMIN' ? 'Administrator' : value === 'MANAGER' ? 'Inventory Manager' : 'Production Staff');

type Built = { asOf: string; part: Omit<ReportPart, 'title'> };
const builders: Record<ReportTab, (reports: InsightReportsService, user: User, query: object) => Promise<Built>> = {
  async summary(reports, user, query) {
    const { asOf, current: now, previous: was, days } = await reports.overview(user, query);
    return { asOf, part: { note: 'Damaged includes items that arrived damaged. Time to finish runs from checkout until the item is marked finished.', sections: [
      headline([['Items received', num(now.received), num(was.received)], ['Items checked out', num(now.checkedOut), num(was.checkedOut)], ['Items finished', num(now.finished), num(was.finished)], ['Items damaged', num(now.damaged), num(was.damaged)], ['Average time to finish', shown(duration(now.averageFinishSeconds)), shown(duration(was.averageFinishSeconds))]]),
      chart('Activity over time', days, [{ key: 'received', label: 'Received', style: 'green' }, { key: 'checkedOut', label: 'Checked out', style: 'blue' }, { key: 'finished', label: 'Finished', style: 'purple' }, { key: 'damaged', label: 'Damaged', style: 'amber' }]),
    ] } };
  },
  async team(reports, user, query) {
    const { asOf, current: now, previous: was, days, people } = await reports.team(user, query);
    return { asOf, part: { note: 'Finished and missing reasons are listed under the person who checked the item out.', sections: [
      headline([['People active', num(now.peopleActive), num(was.peopleActive)], ['Items checked out', num(now.checkedOut), num(was.checkedOut)], ['Items finished', num(now.finished), num(was.finished)], ['Damage reported', num(now.damageReported), num(was.damageReported)], ['Missing reasons', num(now.missingReasons), num(was.missingReasons)]]),
      chart('Team activity over time', days, [{ key: 'checkedOut', label: 'Checked out', style: 'blue' }, { key: 'finished', label: 'Finished', style: 'purple' }, { key: 'damaged', label: 'Damage reported', style: 'amber' }]),
      table('Each person', ['Person', 'Role', 'Deliveries', 'Items received', 'Checked out', 'Finished', 'Damage reported', 'Missing reasons'], people.map((row) => [text(row.active ? row.name : `${row.name} (deactivated)`), text(role(row.role)), num(row.deliveries), num(row.itemsReceived), num(row.checkedOut), num(row.finished), num(row.damageReported), num(row.missingReasons)]), 'No staff yet.'),
    ] } };
  },
  async deliveries(reports, user, query) {
    const { asOf, current: now, previous: was, days, suppliers, products } = await reports.deliveries(user, query);
    const groups = (title: string, first: string, rows: typeof suppliers) => table(title, [first, 'Deliveries', 'Items received', 'Arrived damaged', 'Arrival damage rate', 'Last received'], rows.map((row) => [text(row.name), num(row.deliveries), num(row.received), num(row.arrivedDamaged), shown(rate(row.arrivedDamaged, row.received)), shown(lagos(row.lastReceivedAt))]), 'No deliveries in this period.');
    return { asOf, part: { note: 'Deliveries count on the day they were received in the app, even if the delivery date entered was earlier.', sections: [
      headline([['Deliveries', num(now.deliveries), num(was.deliveries)], ['Items received', num(now.received), num(was.received)], ['Arrived damaged', num(now.arrivedDamaged), num(was.arrivedDamaged)], ['Suppliers delivering', num(now.suppliers), num(was.suppliers)], ['Items per delivery', mean(now.received, now.deliveries), mean(was.received, was.deliveries)]]),
      chart('Deliveries over time', days, [{ key: 'received', label: 'Items received', style: 'green' }, { key: 'arrivedDamaged', label: 'Arrived damaged', style: 'amber' }]),
      groups('By supplier', 'Supplier', suppliers), groups('By product', 'Product', products),
    ] } };
  },
  async money(reports, user, query) {
    const { asOf, current: now, previous: was, days, missingCostLines, valuation, suppliers, products } = await reports.money(user, query);
    const spend = (row: { received: string; costedItems: string; spend: string }) => ngn(row.received !== '0' && row.costedItems === '0' ? null : row.spend);
    const coverage = (total: string, known: string): Cell => ({ csv: `${known} of ${total}`, pdf: `${whole(known)} of ${whole(total)}`, number: true });
    return { asOf, part: { note: 'All amounts are in NGN. Delivery spend covers every item received, including damaged ones. Possible profit is if all usable stock sold at the prices set by then, before expenses. Each figure only counts items that have the prices it needs.', sections: [
      headline([['Delivery spend', spend(now), spend(was)]], 'Headline figures', ['Measure (NGN)', 'This period', 'Previous period']),
      headline([['Stock value at cost', ngn(now.stockValue), ngn(was.stockValue)], ['Possible profit', ngn(now.possibleProfit), ngn(was.possibleProfit)], ['Cost of damaged stock', ngn(now.damagedCost), ngn(was.damagedCost)]], 'Stock figures', ['Measure (NGN)', 'End of this period', 'Start of this period']),
      table('How complete these figures are', ['Check', 'Result'], [[text('Items received in this period that have a cost'), coverage(now.received, now.costedItems)], [text('Usable items that have a cost'), coverage(valuation.usableUnits, valuation.knownCostUnits)], [text('Usable items that have a selling price'), coverage(valuation.usableUnits, valuation.pricedUsableUnits)], [text('Products in deliveries still missing a cost'), num(missingCostLines)]], ''),
      chart('Delivery spend over time', days, [{ key: 'spendKobo', label: 'Delivery spend', style: 'green' }], true),
      table('Spend by supplier', ['Supplier', 'Items received', 'Without a cost', 'Spend (NGN)'], suppliers.map((row) => [text(row.name), num(row.received), num((BigInt(row.received) - BigInt(row.costedItems)).toString()), spend(row)]), 'No deliveries in this period.'),
      table('Stock value by product', ['Product', 'Usable items', 'Value at cost (NGN)', 'Value at selling price (NGN)', 'Possible profit (NGN)'], products.map((row) => [text(row.name), num(row.usableUnits), ngn(row.usableCostValue), ngn(row.potentialSellingValue), ngn(row.potentialGrossProfit)]), 'No stock at the end of this period.', 'At the end of this period.'),
    ] } };
  },
  async production(reports, user, query) {
    const { asOf, current: now, previous: was, days, outcomes, reasons, outNow } = await reports.production(user, query);
    return { asOf, part: { note: 'Items out now ignores the dates chosen.', sections: [
      headline([['Items checked out', num(now.checkedOut), num(was.checkedOut)], ['Items finished', num(now.finished), num(was.finished)], ['Damaged in production', num(now.damaged), num(was.damaged)], ['Average time to finish', shown(duration(now.averageFinishSeconds)), shown(duration(was.averageFinishSeconds))]]),
      chart('Production over time', days, [{ key: 'checkedOut', label: 'Checked out', style: 'blue' }, { key: 'finished', label: 'Finished', style: 'purple' }, { key: 'damaged', label: 'Damaged', style: 'amber' }]),
      table('Where checked-out items are now', ['Outcome', 'Items'], [[text('Finished'), num(outcomes.finished)], [text('Still out'), num(outcomes.stillOut)], [text('Damaged'), num(outcomes.damaged)], [text('Other'), num(outcomes.other)]], '', 'Items checked out in this period.'),
      table('Checkout reasons', ['Reason', 'Items'], reasons.map((row) => [text(reason(row.code)), num(row.items)]), 'Nothing was checked out in this period.'),
      table('How long items have been out', ['Time out', 'Items'], [[text('Under 1 day'), num(outNow.ages.underOneDay)], [text('1 to 3 days'), num(outNow.ages.oneToThreeDays)], [text('3 to 7 days'), num(outNow.ages.threeToSevenDays)], [text('Over 7 days'), num(outNow.ages.overSevenDays)], [text('Total out now'), num(outNow.total)]], ''),
      table('Out the longest', ['Product', 'Item code', 'Checked out by', 'Order ID', 'Out for', 'Since'], outNow.longest.map((row) => [text(`${row.productName} / ${row.variantName}`), text(row.unitCode), text(row.holderName), text(row.orderReference), text(elapsed(row.since, asOf)), text(lagos(row.since, true))]), 'Nothing is checked out.', 'Up to 10 items, oldest checkout first.'),
    ] } };
  },
  async quality(reports, user, query) {
    const { asOf, current: now, previous: was, days, suppliers, products, decisions, counts } = await reports.quality(user, query);
    const groups = (title: string, first: string, rows: typeof suppliers) => table(title, [first, 'Received', 'Arrived damaged', 'Arrival damage rate', 'Damaged later'], rows.map((row) => [text(row.name), num(row.received), num(row.arrivedDamaged), shown(rate(row.arrivedDamaged, row.received)), num(row.reportedDamaged)]), 'No deliveries or damage in this period.');
    return { asOf, part: { note: 'The arrival damage rate is items that arrived damaged out of all items received. Damaged later can include items received before this period.', sections: [
      headline([['Arrival damage rate', shown(rate(now.arrivedDamaged, now.received)), shown(rate(was.arrivedDamaged, was.received))], ['Arrived damaged', num(now.arrivedDamaged), num(was.arrivedDamaged)], ['Damaged later', num(now.reportedDamaged), num(was.reportedDamaged)], ['Average time to decide', shown(duration(now.averageDecisionSeconds)), shown(duration(was.averageDecisionSeconds))], ['Stock counts done', num(now.counts), num(was.counts)], ['Stock counts matched', num(now.countsMatched), num(was.countsMatched)]]),
      chart('Damage over time', days, [{ key: 'arrivedDamaged', label: 'Arrived damaged', style: 'green' }, { key: 'reportedDamaged', label: 'Damaged later', style: 'amber' }]),
      groups('Damage by supplier', 'Supplier', suppliers), groups('Damage by product', 'Product', products),
      table('Damage decisions', ['Decision', 'Items'], decisions.map((row) => [text(damageOutcomeNames[row.outcome] ?? row.outcome), num(row.items)]), 'No damage decisions in this period.'),
      table('Stock count results', ['Result', 'Counts'], counts.map((row) => [text(countStatusNames[row.status] ?? row.status), num(row.counts)]), 'No stock counts in this period.'),
    ] } };
  },
};

/** One report, or every report this person may see. Read only. */
export async function reportFile(reports: InsightReportsService, user: User, input: unknown): Promise<{ file: ReportFile; format: 'csv' | 'pdf'; name: string }> {
  requireCapability(user, 'OPERATIONAL_STOCK');
  const { report: chosen, format: kind, ...rest } = input as Record<string, unknown>;
  const choice = reportExportSchema.safeParse({ report: chosen, format: kind }), period = reportOverviewQuerySchema.safeParse(rest);
  if (!choice.success) throw new BadRequestException(choice.error.issues.map((issue) => issue.message).join('. '));
  if (!period.success) throw new BadRequestException(period.error.issues.map((issue) => issue.message).join('. '));
  const { report, format } = choice.data, filters = period.data;
  const tabs = report !== 'full' ? [report] : (Object.keys(reportTabs) as ReportTab[]).filter((tab) => (tab !== 'team' || can(user.role, 'STAFF_ADMIN')) && (tab !== 'money' || can(user.role, 'FINANCIAL_READ')));
  const query = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined)), parts: ReportPart[] = [];
  let updated = '';
  for (const tab of tabs) {
    const { asOf, part } = await builders[tab](reports, user, query);
    updated = asOf;
    parts.push({ title: reportTabs[tab], ...part });
  }
  const named: string[] = [];
  if (filters.productId) named.push(`Product: ${(await reports.db.product.findFirst({ where: { id: filters.productId, originId: reports.originId }, select: { name: true } }))?.name ?? 'Unknown'}`);
  if (filters.sourceId) {
    const source = await reports.db.supplierSource.findFirst({ where: { id: filters.sourceId, originId: reports.originId }, include: { supplier: true } });
    named.push(`Supplier: ${source ? `${source.supplier.name} / ${source.name}` : 'Unknown'}`);
  }
  const file: ReportFile = { title: report === 'full' ? 'Full report' : `${reportTabs[report]} report`, period: `${lagos(filters.from)} to ${lagos(filters.to)}`, filters: named, updated: lagos(updated, true), parts };
  const name = `dayari-${report}-report-${filters.from}-to-${filters.to}.${format}`;
  return { file, format, name };
}

export async function exportReport(reports: InsightReportsService, user: User, input: unknown): Promise<{ bytes: Buffer; type: string; name: string }> {
  const { file, format, name } = await reportFile(reports, user, input);
  return format === 'csv' ? { bytes: csv(file), type: 'text/csv; charset=utf-8', name } : { bytes: await reportPdf(file), type: 'application/pdf', name };
}
