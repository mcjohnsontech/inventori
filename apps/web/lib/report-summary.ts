/** Ledger quantities arrive as strings; show them with thousands separators. */
export const whole = (value: string) => BigInt(value).toLocaleString('en-GB');

/** "under 1 min", "45 min", "3 h 20 min", "2 d 4 h"; a dash when there is nothing to average. */
export function duration(seconds: number | null) {
  if (seconds === null) return '—';
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return 'under 1 min';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  return hours % 24 ? `${Math.floor(hours / 24)} d ${hours % 24} h` : `${Math.floor(hours / 24)} d`;
}
export const elapsed = (since: string, until: string) => duration(Math.max(0, (Date.parse(until) - Date.parse(since)) / 1000));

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

const percentage = (part: string, total: string) => (total === '0' ? null : (Number(part) / Number(total)) * 100);
/** One decimal place, dropped when whole: "14.3%", "20%". */
const percent = (value: number) => `${Number(value.toFixed(1))}%`;
export function rate(part: string, total: string) {
  const value = percentage(part, total);
  return value === null ? '—' : percent(value);
}
/** Rates are compared side by side: "4%, was 2%" is clearer than "up 100%". */
export function rateChange(now: [string, string], before: [string, string], period: string, none: string) {
  const current = percentage(...now), previous = percentage(...before);
  if (current === null) return none;
  return previous === null ? `No figure for the ${period}` : `${percent(current)}, was ${percent(previous)} in the ${period}`;
}

/** "12.5", "40"; a dash when there is nothing to divide by. */
export const average = (total: string, count: string) => (count === '0' ? '—' : Number((Number(total) / Number(count)).toFixed(1)).toLocaleString('en-GB'));
/** Chart axis label for a kobo amount: "1.5M", "20K", "0". */
export const compactNaira = (kobo: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(kobo / 100);

export type ChartPoint<K extends string> = { day: string; end: string } & Record<K, string>;

/** Long periods are grouped into weeks so the lines stay readable. */
export function chartPoints<K extends string>(days: ({ day: string } & Record<K, string>)[], keys: K[]): ChartPoint<K>[] {
  if (days.length <= 92) return days.map((day) => ({ ...day, end: day.day }));
  const points: ChartPoint<K>[] = [];
  for (let start = 0; start < days.length; start += 7) {
    const week = days.slice(start, start + 7);
    const sums = Object.fromEntries(keys.map((key) => [key, week.reduce((total, day) => total + BigInt(day[key]), 0n).toString()])) as Record<K, string>;
    points.push({ ...sums, day: week[0]!.day, end: week[week.length - 1]!.day });
  }
  return points;
}
