'use client';
import { useEffect, useState } from 'react';
import { reportTabs, type ReportTab } from '@dayari/contracts';
import { notifyAuthFailure } from '../../lib/api';
import { Button, ErrorNotice } from '../ui';

type Choice = 'csv' | 'pdf' | 'full';

/** Downloads use the dates and filters on screen. `query` is null while the dates are invalid. */
export function ReportDownloads({ tab, query }: { tab: ReportTab; query: string | null }) {
  const [busy, setBusy] = useState<Choice | null>(null), [error, setError] = useState('');
  useEffect(() => setError(''), [tab, query]);
  async function download(choice: Choice) {
    setBusy(choice); setError('');
    try {
      const response = await fetch(`/api/reports/export?report=${choice === 'full' ? 'full' : tab}&format=${choice === 'csv' ? 'csv' : 'pdf'}&${query}`, { cache: 'no-store' });
      if (!response.ok) {
        notifyAuthFailure(response);
        const body = await response.json().catch(() => null);
        throw new Error(typeof body?.message === 'string' ? body.message : 'The report could not be downloaded. Please try again.');
      }
      const url = URL.createObjectURL(await response.blob()), link = document.createElement('a');
      link.href = url;
      link.download = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? 'dayari-report';
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (failure) {
      setError(failure instanceof TypeError ? 'The report could not be downloaded. Check your connection and try again.' : (failure as Error).message);
    } finally { setBusy(null); }
  }
  const choices: { choice: Choice; label: string; name: string }[] = [
    { choice: 'csv', label: 'CSV', name: `Download ${reportTabs[tab]} as CSV` },
    { choice: 'pdf', label: 'PDF', name: `Download ${reportTabs[tab]} as PDF` },
    { choice: 'full', label: 'Full report (PDF)', name: 'Download full report (PDF)' },
  ];
  return (
    <div className="space-y-3">
      <div role="group" aria-label="Downloads" className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-grey-2">Download</span>
        {choices.map(({ choice, label, name }) => <Button key={choice} type="button" size="compact" variant="secondary" aria-label={name} aria-busy={busy === choice} disabled={query === null || busy !== null} onClick={() => download(choice)}>{busy === choice ? 'Preparing…' : label}</Button>)}
      </div>
      {error ? <ErrorNotice message={error} /> : null}
    </div>
  );
}
