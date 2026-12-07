'use client';
import { useEffect, useRef, useState } from 'react';
import { DataTable } from '../ui/data-table';
import { Disclosure } from '../ui/disclosure';
import { Panel } from '../ui/panel';
import { formatDate } from '../../lib/format';
import { chartPoints, type ChartPoint } from '../../lib/report-summary';

export type Series<K extends string> = { key: K; label: string; color: string; dash?: string };

/**
 * Colour-blind-checked colours; the dash pattern keeps each line identifiable
 * without colour. A measure keeps its colour on every report.
 */
export const seriesStyles = {
  green: { color: '#1b7f4c' },
  blue: { color: '#2a78d6', dash: '8 4' },
  purple: { color: '#8e44ad', dash: '2 4' },
  amber: { color: '#c98500', dash: '10 4 2 4' },
} as const;

const height = 260, top = 12, bottom = 30, right = 14;
const short = (day: string) => new Date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' });
const label = (point: { day: string; end: string }) => (point.day === point.end ? formatDate(point.day) : `${short(point.day)} – ${formatDate(point.end)}`);
const quantity = (value: string) => BigInt(value).toLocaleString('en-GB');

/** Whole-number gridline spacing: 1, 2, 5, 10, 20, 50… */
function niceStep(max: number) {
  const rough = max / 4, power = 10 ** Math.floor(Math.log10(Math.max(rough, 1)));
  return ([1, 2, 5, 10].find((n) => n * power >= rough) ?? 10) * power;
}

function Key({ color, dash }: { color: string; dash?: string }) {
  return (
    <svg aria-hidden width="24" height="8" className="shrink-0">
      <line x1="0" y1="4" x2="24" y2="4" stroke={color} strokeWidth="2.5" strokeDasharray={dash} />
    </svg>
  );
}

export function ActivityChart<K extends string>({ title = 'Activity over time', days, series, unit = 'Items', format = quantity, tick: tickLabel = (value) => value.toLocaleString('en-GB'), minimum = 1 }: {
  title?: string;
  days: ({ day: string } & Record<K, string>)[];
  series: Series<K>[];
  /** What the lines measure: "Items per day". */
  unit?: string;
  format?: (value: string) => string;
  tick?: (value: number) => string;
  /** The smallest top of the scale, so an empty chart has sensible labels. */
  minimum?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0), [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => setActive(null), [days]);

  const points = chartPoints<K>(days, series.map((line) => line.key)), last = points.length - 1;
  const max = Math.max(minimum, ...points.flatMap((item) => series.map((line) => Number(item[line.key]))));
  const step = niceStep(max), ceiling = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(ceiling / step) + 1 }, (_, index) => index * step);
  const left = 16 + Math.max(...ticks.map((value) => tickLabel(value).length)) * 8;
  const x = (index: number) => (last ? left + (index / last) * (width - left - right) : (left + width - right) / 2);
  const y = (value: number) => top + (1 - value / ceiling) * (height - top - bottom);
  const every = Math.max(1, Math.ceil(points.length / Math.max(1, Math.floor((width - left) / 76))));
  const point = active === null ? undefined : points[active];
  const nearest = (clientX: number, element: Element) => {
    const at = clientX - element.getBoundingClientRect().left;
    setActive(last ? Math.min(last, Math.max(0, Math.round(((at - left) / (width - left - right)) * last))) : 0);
  };
  const tooltipLeft = (at: number) => Math.min(Math.max(0, at > width / 2 ? at - 220 : at + 12), Math.max(0, width - 208));

  return (
    <Panel title={title} description={points.length < days.length ? `${unit} per week` : `${unit} per day`}>
      {series.length > 1 ? (
        <ul className="mb-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-grey-2">
          {series.map((line) => <li key={line.key} className="flex items-center gap-2"><Key color={line.color} dash={line.dash} />{line.label}</li>)}
        </ul>
      ) : null}
      <div ref={box} className="relative min-w-0">
        {width ? (
          <svg
            width={width}
            height={height}
            className="block max-w-full touch-pan-y rounded-lg focus-visible:outline-2 focus-visible:outline-brand"
            role="slider"
            tabIndex={0}
            aria-label={title}
            aria-valuemin={1}
            aria-valuemax={points.length}
            aria-valuenow={(active ?? last) + 1}
            aria-valuetext={label(point ?? points[last]!)}
            onPointerMove={(event) => nearest(event.clientX, event.currentTarget)}
            onPointerLeave={() => setActive(null)}
            onFocus={() => setActive((value) => value ?? last)}
            onBlur={() => setActive(null)}
            onKeyDown={(event) => {
              const now = active ?? last;
              const next = event.key === 'ArrowLeft' ? now - 1 : event.key === 'ArrowRight' ? now + 1 : event.key === 'Home' ? 0 : event.key === 'End' ? last : null;
              if (next === null) return;
              event.preventDefault();
              setActive(Math.min(last, Math.max(0, next)));
            }}
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} stroke="#1b2019" strokeOpacity={tick ? 0.08 : 0.25} />
                <text x={left - 8} y={y(tick) + 4} textAnchor="end" className="fill-grey-2 text-[11px]">{tickLabel(tick)}</text>
              </g>
            ))}
            {points.map((item, index) => (last - index) % every === 0 ? (
              <text key={item.day} x={x(index)} y={height - 8} textAnchor={last && index === last ? 'end' : last && index === 0 ? 'start' : 'middle'} className="fill-grey-2 text-[11px]">{short(item.day)}</text>
            ) : null)}
            {active !== null ? <line x1={x(active)} x2={x(active)} y1={top} y2={height - bottom} stroke="#1b2019" strokeOpacity={0.3} /> : null}
            {series.map((line) => (
              <polyline key={line.key} fill="none" stroke={line.color} strokeWidth={2} strokeLinejoin="round" strokeDasharray={line.dash} points={points.map((item, index) => `${x(index)},${y(Number(item[line.key]))}`).join(' ')} />
            ))}
            {(point ? [active!] : last === 0 ? [0] : []).flatMap((index) => series.map((line) => (
              <circle key={line.key} cx={x(index)} cy={y(Number(points[index]![line.key]))} r={4.5} fill={line.color} stroke="#fff" strokeWidth={2} />
            )))}
          </svg>
        ) : <div style={{ height }} />}
        <div
          role="status"
          className={point ? 'pointer-events-none absolute top-2 z-10 w-52 rounded-xl border border-black/10 bg-white p-3 text-xs shadow-lg' : 'sr-only'}
          style={point ? { left: tooltipLeft(x(active!)) } : undefined}
        >
          {point ? (
            <>
              <p className="mb-2 text-grey-2">{label(point)}</p>
              <ul className="space-y-1">
                {series.map((line) => (
                  <li key={line.key} className="flex items-center gap-2">
                    <Key color={line.color} dash={line.dash} />
                    <strong className="text-ink">{format(point[line.key])}</strong>{' '}
                    <span className="text-grey-2">{line.label}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      </div>
      <Disclosure summary="View chart as a table" className="mt-4">
        <DataTable
          label="Activity by date"
          mobileStack
          rows={points.filter((item) => series.some((line) => item[line.key] !== '0')).reverse()}
          rowKey={(item) => item.day}
          emptyMessage="No activity in this period."
          columns={[
            { key: 'day', label: 'Date', mobileFullWidth: true, cell: (item: ChartPoint<K>) => label(item) },
            ...series.map((line) => ({ key: line.key as string, label: line.label, align: 'right' as const, cell: (item: ChartPoint<K>) => format(item[line.key]) })),
          ]}
        />
      </Disclosure>
    </Panel>
  );
}
