import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles, Pause, Play, RefreshCw } from 'lucide-react';
import { Dialog, Button, Badge, cn } from './ui';
import { API_BASE } from '../config';

interface Plan { batches: number; tokens: number; cost: number | null }
interface Estimate {
  model: string;
  changes: Plan;
  full: Plan;
  reviewed_before: boolean;
  last_full_at: string | null;
  max_tokens: number;
}
interface Status {
  status: 'idle' | 'running' | 'paused' | 'done' | 'failed';
  mode?: 'changes' | 'full';
  total?: number;
  done?: number;
  failed?: number;
  remaining?: number;
  tokens_in?: number;
  tokens_out?: number;
  new_findings?: number;
  finding_count?: number;
  started_at?: string;
  finished_at?: string | null;
  last_full_at?: string | null;
  message?: string;
}

type Props = {
  /** Called when a run finishes or findings change, so the list can reload. */
  onFindingsChanged: () => void;
};

const POLL_MS = 3000;

const fmtTokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${n}`);
const fmtCost = (c: number | null) => (c == null ? '' : c < 0.01 ? 'under $0.01' : `about $${c.toFixed(2)}`);
const fmtWhen = (s?: string | null) => {
  if (!s) return '';
  const d = new Date(s.replace(' ', 'T') + 'Z');
  return isNaN(d.getTime()) ? s : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

/**
 * The batched AI review (roadmap 12 part 3, ADR 0014): reads related pages together, in
 * the background, and only the batches whose pages changed unless a full review is asked for.
 */
const ReviewPanel: React.FC<Props> = ({ onFindingsChanged }) => {
  const [status, setStatus] = useState<Status | null>(null);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [confirmFull, setConfirmFull] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wasRunning = useRef(false);

  const loadEstimate = useCallback(async () => {
    setEstimating(true);
    try {
      const r = await fetch(`${API_BASE}/lint/review/estimate`);
      if (r.ok) setEstimate(await r.json());
    } finally {
      setEstimating(false);
    }
  }, []);

  const loadStatus = useCallback(async () => {
    try {
      const r = await fetch(`${API_BASE}/lint/review`);
      if (!r.ok) return;
      const s: Status = await r.json();
      setStatus(s);
      if (wasRunning.current && s.status !== 'running') {
        onFindingsChanged();
        loadEstimate();
      }
      wasRunning.current = s.status === 'running';
    } catch { /* offline: try again on the next poll */ }
  }, [onFindingsChanged, loadEstimate]);

  useEffect(() => { loadStatus(); loadEstimate(); }, [loadStatus, loadEstimate]);

  useEffect(() => {
    if (status?.status !== 'running') return;
    const t = setInterval(loadStatus, POLL_MS);
    return () => clearInterval(t);
  }, [status?.status, loadStatus]);

  const act = async (path: string, body?: unknown) => {
    setBusy(path);
    setError(null);
    try {
      const r = await fetch(`${API_BASE}/lint/review/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.detail || 'The review could not start.');
      setStatus(data);
      wasRunning.current = data.status === 'running';
      if (data.status !== 'running') { onFindingsChanged(); loadEstimate(); }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
      setConfirmFull(false);
    }
  };

  const running = status?.status === 'running';
  const paused = status?.status === 'paused' || status?.status === 'failed';
  const pct = status?.total ? Math.round(((status.done || 0) / status.total) * 100) : 0;
  const due = estimate?.changes.batches ?? 0;
  const firstTime = estimate ? !estimate.reviewed_before : false;
  const lastFull = status?.last_full_at || estimate?.last_full_at;

  return (
    <section className="rounded-surface border border-line bg-surface p-3 sm:p-4 mb-6" aria-labelledby="ai-review-title">
      <div className="flex items-start gap-2.5">
        <Sparkles className="w-4 h-4 mt-0.5 text-accent-fg shrink-0" aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="ai-review-title" className="text-sm font-semibold text-fg">AI review</h2>
            {running && <Badge tone="accent">Running</Badge>}
            {status?.status === 'paused' && <Badge tone="warning">Paused</Badge>}
            {status?.status === 'failed' && <Badge tone="danger">Stopped</Badge>}
          </div>
          <p className="text-xs text-fg-muted mt-0.5 max-w-xl">
            Reads related pages together, such as a company with its people and callsheets, to find contradictions.
            It runs in the background, and after the first time only looks at what changed.
          </p>

          {running && status && (
            <div className="mt-3" role="status">
              <div className="flex items-center justify-between text-xs text-fg-muted tabular-nums">
                <span>{status.done} of {status.total} batches · {status.new_findings || 0} finding{status.new_findings === 1 ? '' : 's'} so far</span>
                <span>{pct}%</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-surface-muted overflow-hidden">
                <div className="h-full bg-accent transition-all" style={{ width: `${pct}%` }} />
              </div>
              {status.message && <p className="text-xs text-fg-subtle mt-1">{status.message}</p>}
            </div>
          )}

          {!running && status && status.status !== 'idle' && (
            <p className={cn('text-xs mt-2', status.status === 'failed' ? 'text-red-700 dark:text-red-400' : 'text-fg-muted')}>
              {status.status === 'done' && (status.total
                ? `Last review ${fmtWhen(status.finished_at)}: ${status.total} batch${status.total === 1 ? '' : 'es'}, ${status.new_findings || 0} new finding${status.new_findings === 1 ? '' : 's'}, ${fmtTokens((status.tokens_in || 0) + (status.tokens_out || 0))} tokens.`
                : status.message)}
              {paused && `${status.message} ${status.done} of ${status.total} batches done.`}
              {lastFull && !(status.status === 'done' && status.mode === 'full') && ` Last full review ${fmtWhen(lastFull)}.`}
            </p>
          )}

          {error && <p className="text-xs text-red-700 dark:text-red-400 mt-2" role="alert">{error}</p>}

          <div className="flex flex-wrap items-center gap-2 mt-3">
            {running ? (
              <Button size="sm" variant="secondary" icon={<Pause className="w-3.5 h-3.5" />} loading={busy === 'pause'}
                onClick={() => act('pause')}>
                Pause
              </Button>
            ) : (
              <>
                {paused && (
                  <Button size="sm" variant="primary" icon={<Play className="w-3.5 h-3.5" />} loading={busy === 'resume'}
                    disabled={busy !== null} onClick={() => act('resume')}>
                    Resume ({status?.remaining} left)
                  </Button>
                )}
                {!firstTime && (
                  <Button size="sm" variant={paused || due === 0 ? 'secondary' : 'primary'} icon={<RefreshCw className="w-3.5 h-3.5" />}
                    loading={busy === 'start' || estimating} disabled={busy !== null || estimating || !estimate || due === 0}
                    onClick={() => act('start', { mode: 'changes' })}>
                    {estimate && due === 0 ? 'Nothing changed' : `Review changes${estimate ? ` · ${due} batch${due === 1 ? '' : 'es'}` : ''}`}
                  </Button>
                )}
                <Button size="sm" variant={firstTime && !paused ? 'primary' : 'ghost'} disabled={busy !== null || !estimate}
                  onClick={() => setConfirmFull(true)}>
                  {firstTime ? 'Start the first review…' : 'Full review…'}
                </Button>
                {estimate && !firstTime && due > 0 && estimate.changes.cost != null && (
                  <span className="text-xs text-fg-subtle">{fmtCost(estimate.changes.cost)}</span>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {confirmFull && estimate && (
        <Dialog
          open
          onClose={() => setConfirmFull(false)}
          size="md"
          title="Review the whole knowledge base?"
          icon={<Sparkles className="w-4 h-4" />}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirmFull(false)} disabled={busy !== null}>Cancel</Button>
              <Button variant="primary" loading={busy === 'start'} onClick={() => act('start', { mode: 'full' })} data-autofocus>
                Start full review
              </Button>
            </>
          }
        >
          <div className="space-y-2 text-sm text-fg-muted">
            <p>
              {estimate.full.batches} batches of related pages, about {fmtTokens(estimate.full.tokens)} tokens
              {estimate.full.cost != null && <>, <span className="text-fg font-medium">{fmtCost(estimate.full.cost)}</span></>} on {estimate.model}.
            </p>
            <p>It runs in the background; you can leave this page, and pause it at any time. Each batch is saved as it finishes.</p>
            <p className="text-xs text-fg-subtle">
              One run stops at {fmtTokens(estimate.max_tokens)} tokens. After this, “Review changes” only sends batches whose pages changed.
            </p>
          </div>
        </Dialog>
      )}
    </section>
  );
};

export default ReviewPanel;
