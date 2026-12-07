/** Wording shared by on-screen reports and their downloads. */

/** Ledger quantities arrive as strings; show them with thousands separators. */
export const whole = (value: string) => BigInt(value).toLocaleString('en-GB');

/** "under 1 min", "45 min", "3 h 20 min", "2 d 4 h"; a dash when there is nothing to average. */
export function duration(seconds: number | null): string {
  if (seconds === null) return '—';
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return 'under 1 min';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  return hours % 24 ? `${Math.floor(hours / 24)} d ${hours % 24} h` : `${Math.floor(hours / 24)} d`;
}
export const elapsed = (since: string, until: string) => duration(Math.max(0, (Date.parse(until) - Date.parse(since)) / 1000));

export const percentage = (part: string, total: string) => (total === '0' ? null : (Number(part) / Number(total)) * 100);
/** One decimal place, dropped when whole: "14.3%", "20%". */
export const percent = (value: number) => `${Number(value.toFixed(1))}%`;
export function rate(part: string, total: string): string {
  const value = percentage(part, total);
  return value === null ? '—' : percent(value);
}
/** "12.5", "40"; a dash when there is nothing to divide by. */
export const average = (total: string, count: string) => (count === '0' ? '—' : Number((Number(total) / Number(count)).toFixed(1)).toLocaleString('en-GB'));

export const damageOutcomeNames: Record<string, string> = { HELD: 'Held', REWORKED: 'Reworked', DISCARDED: 'Discarded', RETURNED_TO_VENDOR: 'Returned to supplier' };
export const countStatusNames: Record<string, string> = { MATCHED: 'Matched the records', MISMATCH: 'Did not match', STALE: 'Stock moved during the count' };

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
