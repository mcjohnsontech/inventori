import { expect, it } from 'vitest';
import { average, change, chartPoints, compactNaira, duration, elapsed, finishChange, rate, rateChange } from '../../apps/web/lib/report-summary.js';

it('writes durations in plain units', () => {
  expect([0, 60, 2700, 3600, 12000, 86400, 187200].map(duration)).toEqual(['under 1 min', '1 min', '45 min', '1 h', '3 h 20 min', '1 d', '2 d 4 h']);
});
it('describes a change without dividing by zero', () => {
  expect(change('0', '0', 'previous day')).toBe('Same as the previous day');
  expect(change('4', '0', 'previous day')).toBe('None in the previous day');
  expect(change('15', '10', 'previous day')).toBe('▲ 50% vs previous day');
  expect(change('0', '10', 'previous day')).toBe('▼ 100% vs previous day');
  expect(change('1001', '1000', 'previous day')).toBe('▲ under 1% vs previous day');
  expect(finishChange(null, 600, 'previous day', 'No items finished')).toBe('No items finished');
  expect(finishChange(600, 4200, 'previous day', 'No items finished')).toBe('1 h faster vs previous day');
});
it('shows rates without dividing by zero', () => {
  expect([rate('1', '7'), rate('1', '5'), rate('0', '4'), rate('0', '0')]).toEqual(['14.3%', '20%', '0%', '—']);
  expect(rateChange(['1', '5'], ['1', '10'], 'previous day', 'Nothing received')).toBe('20%, was 10% in the previous day');
  expect(rateChange(['1', '5'], ['0', '0'], 'previous day', 'Nothing received')).toBe('No figure for the previous day');
  expect(rateChange(['0', '0'], ['1', '5'], 'previous day', 'Nothing received')).toBe('Nothing received');
  expect(duration(null)).toBe('—');
  expect([average('7', '2'), average('4000', '2'), average('0', '0')]).toEqual(['3.5', '2,000', '—']);
  expect([0, 100, 2000000, 150000000].map(compactNaira)).toEqual(['0', '1', '20K', '1.5M']);
  expect(elapsed('2026-12-07T10:00:00Z', '2026-12-07T11:30:00Z')).toBe('1 h 30 min');
});
it('charts days, and whole weeks for long periods, without losing items', () => {
  const days = (count: number) => Array.from({ length: count }, (_, index) => ({ day: new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10), received: '2', checkedOut: '1', finished: '0', damaged: '0' }));
  const keys: ('received' | 'checkedOut' | 'finished' | 'damaged')[] = ['received', 'checkedOut', 'finished', 'damaged'];
  expect(chartPoints(days(92), keys)).toHaveLength(92);
  const weeks = chartPoints(days(100), keys);
  expect(weeks).toHaveLength(15);
  expect(weeks[0]).toMatchObject({ day: '2026-01-01', end: '2026-01-07', received: '14', checkedOut: '7' });
  expect(weeks.reduce((total, week) => total + Number(week.received), 0)).toBe(200);
});
