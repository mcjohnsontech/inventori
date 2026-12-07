import { fromKobo } from '@dayari/contracts';
import type { ReportFile } from './report-export.js';

/** Names are typed by staff, so a cell a spreadsheet could run as a formula is kept as text. */
export function csvCell(value: string): string {
  const safe = /^[\s]*[=+\-@]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Starts with a byte order mark so Excel reads accented names correctly. */
export function csv(file: ReportFile): Buffer {
  const rows: string[][] = [[file.title], ['Period', file.period], ...file.filters.map((filter) => [filter]), ['Updated', file.updated]];
  for (const part of file.parts) {
    if (part.note) rows.push(['Note', part.note]);
    for (const section of part.sections) {
      rows.push([], [section.title]);
      if (section.kind === 'chart') {
        rows.push(['Date', ...section.series.map((line) => (section.money ? `${line.label} (NGN)` : line.label))]);
        for (const day of section.days) rows.push([day.day, ...day.values.map((value) => (section.money ? fromKobo(BigInt(value)) : value))]);
      } else {
        rows.push(section.columns);
        for (const row of section.rows) rows.push(row.map((cell) => cell.csv));
        if (!section.rows.length) rows.push([section.empty]);
      }
    }
  }
  return Buffer.from('﻿' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n', 'utf8');
}
