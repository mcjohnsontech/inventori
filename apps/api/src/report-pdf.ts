import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';
import { chartPoints } from '@dayari/contracts';
import type { Chart, ReportFile, Table } from './report-export.js';

const regular = fileURLToPath(new URL('../assets/fonts/NotoSans-Regular.ttf', import.meta.url));
const bold = fileURLToPath(new URL('../assets/fonts/NotoSans-Bold.ttf', import.meta.url));
const ink = '#1f2933', muted = '#5f6b76', line = '#d9dee3', shade = '#f3f5f7', brand = '#1b7f4c';
const left = 40, width = 595.28 - left * 2, top = 48, bottom = 841.89 - 56;
const shortDay = (day: string) => new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

export async function reportPdf(file: ReportFile): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true, info: { Title: `Dayari ${file.title}` } });
  const buffers: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => { doc.on('data', (data) => buffers.push(Buffer.from(data))); doc.on('end', () => resolve(Buffer.concat(buffers))); doc.on('error', reject); });
  doc.registerFont('Regular', regular).registerFont('Bold', bold);
  let y = top;
  const font = (name: 'Regular' | 'Bold', size: number, color = ink) => doc.font(name).fontSize(size).fillColor(color);
  /** Characters the font lacks become "?" instead of an empty box. */
  const clean = (value: string) => {
    const coverage = (doc as unknown as { _font: { font: { hasGlyphForCodePoint(code: number): boolean } } })._font.font;
    return [...value.replace(/\s+/g, ' ')].map((character) => (coverage.hasGlyphForCodePoint(character.codePointAt(0)!) ? character : '?')).join('');
  };
  const page = () => { doc.addPage(); y = top; };
  const room = (height: number) => { if (y + height > bottom) page(); };
  const write = (value: string, name: 'Regular' | 'Bold', size: number, color: string, after: number) => {
    font(name, size, color);
    const shown = clean(value), height = doc.heightOfString(shown, { width });
    room(height);
    doc.text(shown, left, y, { width });
    y += height + after;
  };

  function drawTable(table: Table) {
    const size = 8.5, pad = 5;
    const measure = (value: string, name: 'Regular' | 'Bold') => { font(name, size); return doc.widthOfString(clean(value)) + pad * 2 + 4; };
    const words = (value: string) => Math.max(...value.split(' ').map((word) => measure(word, 'Bold')));
    const numeric = table.columns.map((_, index) => table.rows.length > 0 && table.rows.every((row) => row[index]!.number));
    // Number columns stay on one line; text columns share what is left and wrap.
    const natural = table.columns.map((label, index) => Math.max(numeric[index] && table.columns.length > 4 ? words(label) : measure(label, 'Bold'), ...table.rows.map((row) => measure(row[index]!.pdf, 'Regular'))));
    const fixed = natural.reduce((sum, value, index) => sum + (numeric[index] ? value : 0), 0), flexible = natural.reduce((sum, value, index) => sum + (numeric[index] ? 0 : value), 0);
    const space = width - fixed;
    let widths = natural.map((value, index) => (numeric[index] || !flexible ? value : (value / flexible) * space));
    if (space < flexible) {
      // Keep short text columns readable when one long name would squeeze them.
      const cap = space / Math.max(1, numeric.filter((value) => !value).length);
      const small = natural.map((value, index) => !numeric[index] && value <= cap);
      const kept = natural.reduce((sum, value, index) => sum + (small[index] ? value : 0), 0), rest = natural.reduce((sum, value, index) => sum + (!numeric[index] && !small[index] ? value : 0), 0);
      widths = natural.map((value, index) => (numeric[index] || small[index] ? value : (value / rest) * (space - kept)));
    }
    const total = widths.reduce((sum, value) => sum + value, 0);
    widths = widths.map((value) => Math.max(24, (value * width) / total));
    const row = (cells: string[], name: 'Regular' | 'Bold', color: string, fill?: string) => {
      font(name, size, color);
      const texts = cells.map(clean);
      const height = Math.max(...texts.map((value, index) => doc.heightOfString(value || ' ', { width: widths[index]! - pad * 2 }))) + 7;
      if (y + height > bottom) { page(); if (name === 'Regular') row(table.columns, 'Bold', muted, shade); font(name, size, color); }
      if (fill) doc.rect(left, y, width, height).fill(fill).fillColor(color);
      let x = left;
      texts.forEach((value, index) => { doc.text(value, x + pad, y + 3.5, { width: widths[index]! - pad * 2, align: numeric[index] ? 'right' : 'left' }); x += widths[index]!; });
      y += height;
      doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.5).strokeColor(line).stroke();
    };
    if (!table.rows.length) { write(table.empty, 'Regular', 9, muted, 14); return; }
    row(table.columns, 'Bold', muted, shade);
    for (const cells of table.rows) row(cells.map((cell) => cell.pdf), 'Regular', ink);
    y += 18;
  }

  function drawChart(chart: Chart) {
    const keys = chart.series.map((_, index) => String(index));
    const points = chartPoints(chart.days.map((day) => ({ day: day.day, ...Object.fromEntries(day.values.map((value, index) => [String(index), value])) }) as { day: string } & Record<string, string>), keys);
    const value = (point: Record<string, string>, key: string) => Number(point[key]) / (chart.money ? 100 : 1);
    const highest = Math.max(4, ...points.flatMap((point) => keys.map((key) => value(point, key))));
    const power = 10 ** Math.floor(Math.log10(highest / 4));
    const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((size) => size * 4 >= highest && (chart.money || Number.isInteger(size)))!;
    let x = left;
    chart.series.forEach((series) => {
      doc.moveTo(x, y + 6).lineTo(x + 22, y + 6).lineWidth(1.8).strokeColor(series.color);
      if (series.dash) doc.dash(series.dash, {}); else doc.undash();
      doc.stroke().undash();
      font('Regular', 8.5).text(series.label, x + 27, y, { lineBreak: false });
      x += 27 + doc.widthOfString(series.label) + 18;
    });
    font('Regular', 8, muted).text(points.length < chart.days.length ? chart.unit.replace('per day', 'per week') : chart.unit, left, y, { width, align: 'right' });
    y += 22;
    const plot = { x: left + 38, width: width - 60, height: 130 };
    const across = (index: number) => plot.x + (points.length === 1 ? plot.width / 2 : (index / (points.length - 1)) * plot.width);
    const up = (amount: number) => y + plot.height - (amount / (step * 4)) * plot.height;
    for (let tick = 0; tick <= 4; tick++) {
      doc.moveTo(plot.x, up(tick * step)).lineTo(plot.x + plot.width, up(tick * step)).lineWidth(0.5).strokeColor(line).stroke();
      font('Regular', 7.5, muted).text(compact.format(tick * step), left, up(tick * step) - 5, { width: 32, align: 'right' });
    }
    chart.series.forEach((series, index) => {
      const key = keys[index]!;
      if (points.length === 1) { doc.circle(across(0), up(value(points[0]!, key)), 3).fill(series.color); return; }
      points.forEach((point, position) => { if (position) doc.lineTo(across(position), up(value(point, key))); else doc.moveTo(across(0), up(value(point, key))); });
      doc.lineWidth(1.6).lineJoin('round').strokeColor(series.color);
      if (series.dash) doc.dash(series.dash, {}); else doc.undash();
      doc.stroke().undash();
    });
    const labels = points.length <= 7 ? points.length : 5;
    for (let label = 0; label < labels; label++) {
      const index = labels === 1 ? 0 : Math.round((label / (labels - 1)) * (points.length - 1));
      const place = across(index) - 30;
      font('Regular', 7.5, muted).text(shortDay(points[index]!.day), place, y + plot.height + 6, { width: 60, align: 'center' });
    }
    y += plot.height + 36;
  }

  doc.rect(left, y, 28, 4).fill(brand);
  y += 12;
  write(file.title, 'Bold', 22, ink, 4);
  write(file.period, 'Regular', 11, ink, 2);
  for (const filter of file.filters) write(filter, 'Regular', 9, muted, 2);
  write(`Updated ${file.updated}, Lagos time`, 'Regular', 9, muted, 18);
  file.parts.forEach((part, index) => {
    if (index) page();
    if (file.parts.length > 1) write(part.title, 'Bold', 16, brand, 4);
    if (part.note) write(part.note, 'Regular', 8.5, muted, 14);
    for (const section of part.sections) {
      // Keep short tables whole, and never leave a heading alone at the foot of a page.
      room(section.kind === 'chart' ? 215 : section.rows.length <= 8 ? 60 + section.rows.length * 19 : 110);
      write(section.title, 'Bold', 11, ink, section.kind === 'table' && section.note ? 1 : 6);
      if (section.kind === 'chart') { drawChart(section); continue; }
      if (section.note) write(section.note, 'Regular', 8.5, muted, 6);
      drawTable(section);
    }
  });
  const pages = doc.bufferedPageRange().count;
  for (let index = 0; index < pages; index++) {
    doc.switchToPage(index);
    font('Regular', 8, muted).text(clean(`Dayari Inventory · ${file.title} · ${file.period}`), left, 841.89 - 36, { width: width - 80, lineBreak: false });
    doc.text(`Page ${index + 1} of ${pages}`, left, 841.89 - 36, { width, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}
