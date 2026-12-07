import { writeFileSync, mkdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { csv, csvCell } from '../../apps/api/src/report-csv.js';
import { reportPdf } from '../../apps/api/src/report-pdf.js';
import type { Cell, ReportFile } from '../../apps/api/src/report-export.js';

const text = (value: string): Cell => ({ csv: value, pdf: value }), num = (value: string): Cell => ({ csv: value, pdf: Number(value).toLocaleString('en-GB'), number: true });
const days = Array.from({ length: 30 }, (_, index) => ({ day: new Date(Date.UTC(2026, 10, 8 + index)).toISOString().slice(0, 10), values: [String((index * 7) % 23), String((index * 5) % 11)] }));
const file: ReportFile = { title: 'Full report', period: '8 Nov 2026 to 7 Dec 2026', filters: ['Product: Café "A5", lined'], updated: '7 Dec 2026, 10:00', parts: ['Summary', 'Money'].map((title, part) => ({ title, note: 'A note about these figures.', sections: [
  { kind: 'table', title: 'Headline figures', columns: ['Measure', 'This period', 'Previous period'], rows: [[text('Items received'), num('1200'), num('0')]], empty: '' },
  { kind: 'chart', title: 'Over time', unit: 'Items per day', days, money: part === 1, series: [{ label: 'Received', color: '#1b7f4c' }, { label: 'Damaged', color: '#c98500', dash: [10, 4, 2, 4] }] },
  { kind: 'table', title: 'By product', columns: ['Product', 'Role', 'Deliveries', 'Items received', 'Checked out', 'Finished', 'Damage reported', 'Missing reasons'], rows: Array.from({ length: 60 }, (_, index) => [text(index % 9 ? `Product ${index}` : 'Luxury hardcover executive notebook with elastic band 🖊 and a very long name'), text('Inventory Manager'), ...Array.from({ length: 6 }, () => num(String(index * 1234)))]), empty: '' },
  { kind: 'table', title: 'Nothing here', columns: ['A'], rows: [], empty: 'No deliveries in this period.' },
] })) };

it('quotes cells and keeps typed names from running as spreadsheet formulas', () => {
  expect(['=1+1', '+44', '@x', ' =x', '-cmd'].map(csvCell)).toEqual(["'=1+1", "'+44", "'@x", "' =x", "'-cmd"]);
  expect(['-12.50', '7', 'a,b', 'say "hi"', 'two\nlines', '=A,B'].map(csvCell)).toEqual(['-12.50', '7', '"a,b"', '"say ""hi"""', '"two\nlines"', `"'=A,B"`]);
});
it('writes a CSV Excel reads as UTF-8, with plain numbers and money in naira', () => {
  const out = csv(file).toString('utf8');
  expect(out.startsWith('﻿Full report\r\n')).toBe(true);
  expect(out).toContain('"Product: Café ""A5"", lined"');
  expect(out).toContain('\r\nItems received,1200,0\r\n');
  expect(out).toContain('\r\n2026-11-09,7,5\r\n');
  expect(out).toContain('\r\nDate,Received (NGN),Damaged (NGN)\r\n2026-11-08,0.00,0.00\r\n2026-11-09,0.07,0.05\r\n');
  expect(out).toContain('\r\nNo deliveries in this period.\r\n');
});
it('renders long tables, charts, single days and unsupported characters to PDF', async () => {
  const bytes = await reportPdf(file);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  if (process.env.REPORT_PDF_OUT) { mkdirSync(process.env.REPORT_PDF_OUT, { recursive: true }); writeFileSync(process.env.REPORT_PDF_OUT + '/sample.pdf', bytes); }
  const oneDay = { ...file, parts: file.parts.map((part) => ({ ...part, sections: part.sections.map((section) => (section.kind === 'chart' ? { ...section, days: days.slice(0, 1) } : section)) })) };
  expect((await reportPdf(oneDay)).subarray(0, 5).toString()).toBe('%PDF-');
});
