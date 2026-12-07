import { duration, percent, percentage } from '@dayari/contracts';
export { average, chartPoints, duration, elapsed, rate, whole, type ChartPoint } from '@dayari/contracts';

/** Plain-language change; more is not always better, so it says nothing about good or bad. */
export function change(now: string, before: string, period: string) {
  const current = BigInt(now), previous = BigInt(before);
  if (current === previous) return `Same as the ${period}`;
  if (previous === 0n) return `None in the ${period}`;
  const percent = Math.round((Math.abs(Number(current - previous)) / Number(previous)) * 100);
  return `${current > previous ? '▲' : '▼'} ${percent < 1 ? 'under 1' : percent.toLocaleString('en-GB')}% vs ${period}`;
}

export function finishChange(now: number | null, before: number | null, period: string, none: string) {
  if (now === null) return none;
  if (before === null) return `None in the ${period}`;
  const gap = Math.abs(now - before);
  return gap < 60 ? `Same as the ${period}` : `${duration(gap)} ${now < before ? 'faster' : 'slower'} vs ${period}`;
}

/** Rates are compared side by side: "4%, was 2%" is clearer than "up 100%". */
export function rateChange(now: [string, string], before: [string, string], period: string, none: string) {
  const current = percentage(...now), previous = percentage(...before);
  if (current === null) return none;
  return previous === null ? `No figure for the ${period}` : `${percent(current)}, was ${percent(previous)} in the ${period}`;
}

/** Chart axis label for a kobo amount: "1.5M", "20K", "0". */
export const compactNaira = (kobo: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(kobo / 100);
