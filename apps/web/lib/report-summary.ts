import type { OverviewCounts, OverviewReport } from '@dayari/contracts';

/** "under 1 min", "45 min", "3 h 20 min", "2 d 4 h". */
export function duration(seconds: number) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return 'under 1 min';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  return hours % 24 ? `${Math.floor(hours / 24)} d ${hours % 24} h` : `${Math.floor(hours / 24)} d`;
}

/** Plain-language change; more is not always better, so it says nothing about good or bad. */
export function change(now: string, before: string, period: string) {
  const current = BigInt(now), previous = BigInt(before);
  if (current === previous) return `Same as the ${period}`;
  if (previous === 0n) return `None in the ${period}`;
  const percent = Math.round((Math.abs(Number(current - previous)) / Number(previous)) * 100);
  return `${current > previous ? '▲' : '▼'} ${percent < 1 ? 'under 1' : percent.toLocaleString('en-GB')}% vs ${period}`;
}

export function finishChange(now: number | null, before: number | null, period: string) {
  if (now === null) return 'No items finished';
  if (before === null) return `None in the ${period}`;
  const gap = Math.abs(now - before);
  return gap < 60 ? `Same as the ${period}` : `${duration(gap)} ${now < before ? 'faster' : 'slower'} vs ${period}`;
}

export type ChartPoint = OverviewCounts & { day: string; end: string };

/** Long periods are grouped into weeks so the lines stay readable. */
export function chartPoints(days: OverviewReport['days']): ChartPoint[] {
  if (days.length <= 92) return days.map((day) => ({ ...day, end: day.day }));
  const points: ChartPoint[] = [];
  for (let start = 0; start < days.length; start += 7) {
    const week = days.slice(start, start + 7);
    const sum = (key: keyof OverviewCounts) => week.reduce((total, day) => total + BigInt(day[key]), 0n).toString();
    points.push({ day: week[0]!.day, end: week[week.length - 1]!.day, received: sum('received'), checkedOut: sum('checkedOut'), finished: sum('finished'), damaged: sum('damaged') });
  }
  return points;
}
