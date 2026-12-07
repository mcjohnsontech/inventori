import { expect, it } from 'vitest';
import { change, chartPoints, duration, finishChange } from '../../apps/web/lib/report-summary.js';

it('writes durations in plain units', () => {
  expect([0, 60, 2700, 3600, 12000, 86400, 187200].map(duration)).toEqual(['under 1 min', '1 min', '45 min', '1 h', '3 h 20 min', '1 d', '2 d 4 h']);
});
it('describes a change without dividing by zero', () => {
  expect(change('0', '0', 'previous day')).toBe('Same as the previous day');
  expect(change('4', '0', 'previous day')).toBe('None in the previous day');
  expect(change('15', '10', 'previous day')).toBe('▲ 50% vs previous day');
  expect(change('0', '10', 'previous day')).toBe('▼ 100% vs previous day');
  expect(change('1001', '1000', 'previous day')).toBe('▲ under 1% vs previous day');
  expect(finishChange(null, 600, 'previous day')).toBe('No items finished');
  expect(finishChange(600, 4200, 'previous day')).toBe('1 h faster vs previous day');
});
it('charts days, and whole weeks for long periods, without losing items', () => {
  const days = (count: number) => Array.from({ length: count }, (_, index) => ({ day: new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10), received: '2', checkedOut: '1', finished: '0', damaged: '0' }));
  expect(chartPoints(days(92))).toHaveLength(92);
  const weeks = chartPoints(days(100));
  expect(weeks).toHaveLength(15);
  expect(weeks[0]).toMatchObject({ day: '2026-01-01', end: '2026-01-07', received: '14', checkedOut: '7' });
  expect(weeks.reduce((total, week) => total + Number(week.received), 0)).toBe(200);
});
