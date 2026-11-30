import { Badge, Button, cn } from './ui';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  AlertCircle, AlertTriangle, Lightbulb, CheckSquare, Square, Wrench, CheckCircle2,
  ListChecks, ChevronRight, X,
} from 'lucide-react';
import { API_BASE } from '../config';
import SnapshotsPanel from './SnapshotsPanel';
import FixReview, { FixEdit, EditPreview } from './FixReview';
import ReviewPanel from './ReviewPanel';

type Severity = 'error' | 'warning' | 'suggestion';

interface LintFinding {
  severity: Severity;
  page: string;
  description: string;
  fix_confidence: 'full' | 'stub' | 'needs_source';
  fix_description: string;
  check?: string;
  source?: 'ai' | 'rule';
  /** A ready-made fix from the checks, and its button label. */
  quick_fix?: string;
  edits?: FixEdit[];
  /** AI review findings: stable id, for dismissing. */
  id?: string;
}

interface LintReport {
  findings: LintFinding[];
  summary: string;
}

interface FixReport {
  files_changed: string[];
  skipped: string[];
  summary: string;
  snapshot_id: string;
  applied?: number[];
}

interface Review {
  previews: EditPreview[];
  skipped: string[];
  summary?: string;
  /** Report index of the finding each preview fixes (-1 if unknown). */
  findingOf: number[];
}

interface Props {
  /** Opens a wiki page (path like 'contacts/jane-doe.md'). */
  onOpenPage?: (path: string) => void;
}

// One group per check, in the order worth reading them (roadmap 12 part 1).
const CHECKS: { id: string; label: string; hint: string }[] = [
  { id: 'data', label: 'Import problems', hint: 'Shapes a bad callsheet import leaves behind, and pages that may record a child. Fix these first.' },
  { id: 'broken_link', label: 'Broken links', hint: 'Links to pages that don’t exist.' },
  { id: 'frontmatter', label: 'Page fields', hint: 'Fields at the top of a page that don’t load, or a required field that’s empty.' },
  { id: 'field_values', label: 'Values the section doesn’t allow', hint: 'Shown once per field. Either the values or the section’s settings need updating.' },
  { id: 'duplicate', label: 'Possible duplicates', hint: 'Pages in the same section that may be the same person or company.' },
  { id: 'last_job_date', label: 'Last job dates behind', hint: 'Companies whose last job date is older than a callsheet they appear on.' },
  { id: 'orphan', label: 'Orphan pages', hint: 'Pages nothing else links to.' },
  { id: 'ai', label: 'AI review', hint: 'Contradictions found by the AI review. Select any to get fixes you can review, or dismiss ones that are wrong.' },
];
const SHOWN = 10;

const SEVERITY: Record<Severity, { label: string; icon: React.ReactNode; tone: 'danger' | 'warning' | 'accent' }> = {
  error: { label: 'Error', icon: <AlertCircle className="w-4 h-4 text-red-500" aria-hidden="true" />, tone: 'danger' },
  warning: { label: 'Warning', icon: <AlertTriangle className="w-4 h-4 text-amber-500" aria-hidden="true" />, tone: 'warning' },
  suggestion: { label: 'Suggestion', icon: <Lightbulb className="w-4 h-4 text-blue-500" aria-hidden="true" />, tone: 'accent' },
};
const RANK: Record<Severity, number> = { error: 0, warning: 1, suggestion: 2 };

const FIX_CONFIDENCE = {
  full: { label: 'Full fix', tone: 'success' as const },
  stub: { label: 'Stub', tone: 'warning' as const },
  needs_source: { label: 'Needs source', tone: 'neutral' as const },
};

const checkOf = (f: LintFinding) => f.check || (f.description.startsWith('Data rule:') ? 'data' : 'ai');

/** Renders [[wikilinks]] in a finding as buttons that open the page. */
const LinkedText: React.FC<{ text: string; onOpenPage?: (path: string) => void }> = ({ text, onOpenPage }) => {
  const parts = text.replace(/^Data rule:\s*/, '').split(/(\[\[[^\]]+\]\])/g);
  return (
    <>
      {parts.map((part, i) => {
        const m = part.match(/^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]$/);
        if (!m) return <React.Fragment key={i}>{part}</React.Fragment>;
        const target = m[1].trim().replace(/\.md$/, '');
        const label = m[2]?.trim() || target;
        if (!onOpenPage || !target.includes('/')) return <span key={i} className="font-medium">{label}</span>;
        return (
          <button
            key={i}
            onClick={(e) => { e.stopPropagation(); onOpenPage(`${target}.md`); }}
            className="focus-ring rounded-sm font-medium text-accent-fg hover:underline"
          >
            {label}
          </button>
        );
      })}
    </>
  );
};

const LintView: React.FC<Props> = ({ onOpenPage }) => {
  const [report, setReport] = useState<LintReport | null>(null);
  const [loading, setLoading] = useState<'checks' | null>(null);
  const [ai, setAi] = useState<LintFinding[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [applying, setApplying] = useState(false);
  const [planning, setPlanning] = useState<string | null>(null); // what is being prepared
  const [review, setReview] = useState<Review | null>(null);
  const [fixReport, setFixReport] = useState<FixReport | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [expandedAll, setExpandedAll] = useState<Set<string>>(new Set());
  const [snapshotsKey, setSnapshotsKey] = useState(0);
  const snapshotsPanelRef = useRef<HTMLDivElement>(null);

  const loadAi = useCallback(async () => {
    try {
      const r = await fetch(`${API_BASE}/lint/review/findings`);
      if (r.ok) { setAi(await r.json()); setSelected(new Set()); }
    } catch { /* the panel shows errors */ }
  }, []);
  useEffect(() => { loadAi(); }, [loadAi]);

  const run = async () => {
    setLoading('checks');
    setError(null);
    setReport(null);
    setSelected(new Set());
    setFixReport(null);
    setCollapsed(new Set());
    setExpandedAll(new Set());
    try {
      const response = await fetch(`${API_BASE}/lint/checks`, { method: 'POST' });
      if (!response.ok) throw new Error('The checks failed to run.');
      setReport(await response.json());
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(null);
    }
  };

  const toggle = (setter: React.Dispatch<React.SetStateAction<Set<any>>>, key: string | number) =>
    setter(prev => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });

  // Check findings (this run) then stored AI review findings; indexes run across both.
  const findings: LintFinding[] = [...(report?.findings ?? []), ...ai];
  const nChecks = report?.findings.length ?? 0;
  const aiIndexes = findings.map((f, i) => (checkOf(f) === 'ai' ? i : -1)).filter(i => i >= 0);

  const dismissAi = async (ids: string[]) => {
    if (!ids.length) return;
    try {
      await fetch(`${API_BASE}/lint/review/dismiss`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }),
      });
    } catch { /* still hide it here */ }
    const gone = new Set(ids);
    setAi(prev => prev.filter(f => !f.id || !gone.has(f.id)));
    setSelected(new Set());
  };
  const allSelected = aiIndexes.length > 0 && aiIndexes.every(i => selected.has(i));

  const post = async (path: string, body: unknown) => {
    const response = await fetch(`${API_BASE}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error('fail');
    return response.json();
  };

  /** AI findings: the AI proposes small edits, shown for review. Nothing is written yet. */
  const planSelected = async () => {
    if (selected.size === 0) return;
    const order = Array.from(selected).sort((a, b) => a - b);
    setPlanning('ai');
    setError(null);
    setFixReport(null);
    try {
      const plan = await post('lint/fix/plan', { findings: order.map(i => findings[i]) });
      setReview({
        previews: plan.previews,
        skipped: plan.skipped,
        summary: plan.summary,
        findingOf: plan.previews.map((p: EditPreview) => order[(p.edit.finding || 0) - 1] ?? -1),
      });
    } catch {
      setError('The AI couldn’t prepare fixes. Try again, or fix these by hand.');
    } finally {
      setPlanning(null);
    }
  };

  /** Check findings with a ready-made fix: preview their edits. */
  const previewQuickFixes = async (indexes: number[], key: string) => {
    const edits: FixEdit[] = [];
    const findingOf: number[] = [];
    indexes.forEach(i => (findings[i].edits || []).forEach(e => { edits.push(e); findingOf.push(i); }));
    if (edits.length === 0) return;
    setPlanning(key);
    setError(null);
    setFixReport(null);
    try {
      const previews: EditPreview[] = await post('lint/fix/preview', { edits });
      setReview({ previews, skipped: [], findingOf });
    } catch {
      setError('Couldn’t prepare the fix.');
    } finally {
      setPlanning(null);
    }
  };

  const applyReview = async (indexes: number[]) => {
    if (!review) return;
    setApplying(true);
    try {
      const data: FixReport = await post('lint/fix/apply', { edits: indexes.map(i => review.previews[i].edit) });
      setFixReport(data);
      // Drop findings that are now fixed: every edit chosen for them applied.
      const applied = new Set((data.applied || []).map(j => indexes[j]));
      const done = new Set<number>();
      const failed = new Set<number>();
      indexes.forEach(i => (applied.has(i) ? done : failed).add(review.findingOf[i]));
      failed.forEach(f => done.delete(f));
      done.delete(-1);
      const fixedAi = Array.from(done).filter(i => i >= nChecks).map(i => findings[i].id || '').filter(Boolean);
      if (fixedAi.length) await dismissAi(fixedAi);
      if (Array.from(done).some(i => i < nChecks)) {
        setReport(r => {
          if (!r) return r;
          const findings = r.findings.filter((_f, i) => !done.has(i));
          const left = findings.length;
          return {
            findings,
            summary: left ? `${left} finding${left === 1 ? '' : 's'} left. Run the checks again for a fresh list.` : 'All fixed. Run the checks again to confirm.',
          };
        });
      }
      setSelected(new Set());
      setReview(null);
      setSnapshotsKey(k => k + 1);
    } catch {
      setError('The fixes couldn’t be applied. Nothing was changed.');
      setReview(null);
    } finally {
      setApplying(false);
    }
  };

  const groups = CHECKS.map(c => ({
    ...c,
    items: findings
      .map((finding, index) => ({ finding, index }))
      .filter(({ finding }) => checkOf(finding) === c.id)
      .sort((a, b) => RANK[a.finding.severity] - RANK[b.finding.severity]),
  })).filter(g => g.items.length > 0);

  return (
    <div className="h-full w-full overflow-y-auto">
      <div className="px-4 py-5 sm:px-8 sm:py-8 max-w-3xl mx-auto pb-24">
        <div className="mb-6">
          <h1 className="text-2xl font-semibold text-fg tracking-tight">Wiki lint</h1>
          <p className="text-sm text-fg-muted mt-1 max-w-xl">
            Checks every page for broken links, orphan pages, field problems and likely duplicates. Takes a few seconds and uses no AI.
          </p>
          <div className="flex flex-wrap items-center gap-2 mt-4">
            <Button variant="primary" loading={loading === 'checks'} disabled={loading !== null} onClick={run}
              icon={<ListChecks className="w-4 h-4" />}>
              {loading === 'checks' ? 'Checking…' : 'Run checks'}
            </Button>
          </div>
        </div>

        <ReviewPanel onFindingsChanged={loadAi} />

        {loading && (
          <div className="space-y-1" role="status">
            <p className="text-sm text-fg-muted">
              Checking every page…
            </p>
            <div className="space-y-3 max-w-xl animate-pulse mt-4">
              <div className="h-3.5 bg-surface-muted rounded-full w-3/4"></div>
              <div className="h-3.5 bg-surface-muted rounded-full w-full"></div>
              <div className="h-3.5 bg-surface-muted rounded-full w-5/6"></div>
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-900/30 rounded-surface text-red-700 dark:text-red-400 text-sm mb-4" role="alert">
            {error}
          </div>
        )}

        {fixReport && (
          <div className="p-4 bg-green-50 dark:bg-green-900/10 border border-green-200 dark:border-green-900/30 rounded-surface mb-6">
            <div className="flex items-center gap-2 mb-2">
              <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400 flex-shrink-0" />
              <p className="text-green-800 dark:text-green-300 font-semibold">{fixReport.summary}</p>
            </div>
            {fixReport.files_changed.length > 0 && (
              <ul className="text-sm text-green-700 dark:text-green-400 space-y-1 ml-7">
                {fixReport.files_changed.map(f => (
                  <li key={f} className="font-mono break-all">
                    {onOpenPage ? (
                      <button onClick={() => onOpenPage(f)} className="focus-ring rounded-sm hover:underline text-left">
                        {f.replace(/\.md$/, '')}
                      </button>
                    ) : f}
                  </li>
                ))}
              </ul>
            )}
            {fixReport.skipped.length > 0 && (
              <div className="mt-3 ml-7">
                <p className="text-sm font-medium text-amber-700 dark:text-amber-400">Skipped:</p>
                <ul className="text-sm text-amber-600 dark:text-amber-500 space-y-1 mt-1">
                  {fixReport.skipped.map((s, i) => <li key={i}>{s}</li>)}
                </ul>
              </div>
            )}
            {fixReport.snapshot_id && <p className="text-xs text-fg-muted mt-3 ml-7">
              Snapshot saved ·{' '}
              <button
                onClick={() => snapshotsPanelRef.current?.scrollIntoView({ behavior: 'smooth' })}
                className="focus-ring rounded-sm text-blue-600 dark:text-blue-400 hover:underline"
              >
                restore if needed
              </button>
            </p>}
          </div>
        )}

        {(report || ai.length > 0) && (
          <div className="space-y-4">
            {report && <div className={cn(
              'flex items-start gap-3 p-3 rounded-surface border',
              report.findings.length === 0
                ? 'bg-green-50 dark:bg-green-900/10 border-green-200 dark:border-green-900/30'
                : 'bg-surface-muted border-line',
            )}>
              {report.findings.length === 0
                ? <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400 flex-shrink-0" aria-hidden="true" />
                : <ListChecks className="w-5 h-5 text-fg-muted flex-shrink-0" aria-hidden="true" />}
              <p className={cn('text-sm font-medium', report.findings.length === 0 ? 'text-green-800 dark:text-green-300' : 'text-fg')}>
                {report.summary}
              </p>
            </div>}

            {groups.map(group => {
              const open = !collapsed.has(group.id);
              const worst = group.items[0].finding.severity;
              const showAll = expandedAll.has(group.id);
              const items = showAll ? group.items : group.items.slice(0, SHOWN);
              const isAi = group.id === 'ai';
              const fixable = group.items.filter(({ finding }) => (finding.edits || []).length > 0).map(({ index }) => index);
              return (
                <section key={group.id} className="rounded-surface border border-line bg-surface">
                  <button
                    onClick={() => toggle(setCollapsed, group.id)}
                    aria-expanded={open}
                    className="focus-ring w-full flex items-start gap-2.5 px-3 py-2.5 text-left rounded-surface hover:bg-surface-muted/60"
                  >
                    <ChevronRight className={cn('w-4 h-4 mt-0.5 text-fg-subtle shrink-0 transition-transform', open && 'rotate-90')} aria-hidden="true" />
                    <span className="mt-0.5 shrink-0">{SEVERITY[worst].icon}</span>
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-fg">{group.label}</span>
                        <Badge tone={SEVERITY[worst].tone}>{group.items.length}</Badge>
                      </span>
                      <span className="block text-xs text-fg-muted mt-0.5">{group.hint}</span>
                    </span>
                  </button>

                  {open && (
                    <div className="border-t border-line">
                      {!isAi && fixable.length > 1 && (
                        <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-line">
                          <span className="text-xs text-fg-muted">{fixable.length} of these have a ready-made fix.</span>
                          <Button size="xs" variant="secondary" icon={<Wrench className="w-3.5 h-3.5" />}
                            loading={planning === `group:${group.id}`} disabled={planning !== null}
                            onClick={() => previewQuickFixes(fixable, `group:${group.id}`)}>
                            Review all {fixable.length} fixes
                          </Button>
                        </div>
                      )}
                      {isAi && aiIndexes.length > 1 && (
                        <div className="flex items-center justify-between px-3 py-1.5 border-b border-line">
                          <span className="text-xs text-fg-muted tabular-nums">{selected.size} selected</span>
                          <Button size="xs" variant="ghost" onClick={() => setSelected(allSelected ? new Set() : new Set(aiIndexes))}>
                            {allSelected ? 'Deselect all' : 'Select all'}
                          </Button>
                        </div>
                      )}
                      <ul className="divide-y divide-line">
                        {items.map(({ finding, index }) => {
                          const isChecked = selected.has(index);
                          const isPage = finding.page.endsWith('.md');
                          const body = (
                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                                {isPage && onOpenPage ? (
                                  <button
                                    onClick={(e) => { e.stopPropagation(); onOpenPage(finding.page); }}
                                    className="focus-ring rounded-sm text-xs font-mono text-accent-fg hover:underline break-all text-left"
                                  >
                                    {finding.page.replace(/\.md$/, '')}
                                  </button>
                                ) : (
                                  <span className="text-xs font-mono text-fg-muted break-all">{finding.page}</span>
                                )}
                                {finding.severity !== worst && (
                                  <Badge tone={SEVERITY[finding.severity].tone}>{SEVERITY[finding.severity].label}</Badge>
                                )}
                                {isAi && <Badge tone={FIX_CONFIDENCE[finding.fix_confidence].tone}>{FIX_CONFIDENCE[finding.fix_confidence].label}</Badge>}
                              </div>
                              <p className="text-sm text-fg break-words"><LinkedText text={finding.description} onOpenPage={onOpenPage} /></p>
                              {finding.fix_description && (
                                <p className="text-xs text-fg-muted mt-0.5">
                                  <LinkedText text={finding.fix_description.replace(/^By hand:\s*/, '')} onOpenPage={onOpenPage} />
                                </p>
                              )}
                              {isAi && finding.id && (
                                <Button size="xs" variant="ghost" className="mt-1 -ml-1.5" icon={<X className="w-3.5 h-3.5" />}
                                  onClick={(e) => { e.stopPropagation(); dismissAi([finding.id!]); }}
                                  onKeyDown={(e) => e.stopPropagation()}>
                                  Dismiss
                                </Button>
                              )}
                              {!isAi && (finding.edits || []).length > 0 && (
                                <Button size="xs" variant="secondary" className="mt-1.5" icon={<Wrench className="w-3.5 h-3.5" />}
                                  loading={planning === `one:${index}`} disabled={planning !== null}
                                  onClick={() => previewQuickFixes([index], `one:${index}`)}>
                                  {finding.quick_fix || 'Fix'}…
                                </Button>
                              )}
                            </div>
                          );
                          return isAi ? (
                            <li
                              key={index}
                              className={cn('flex items-start gap-3 px-3 py-2.5 cursor-pointer focus-ring', isChecked && 'bg-accent-soft/50')}
                              onClick={() => toggle(setSelected, index)}
                              role="checkbox"
                              aria-checked={isChecked}
                              tabIndex={0}
                              onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(setSelected, index); } }}
                            >
                              <span className="mt-0.5 flex-shrink-0">
                                {isChecked
                                  ? <CheckSquare className="w-4 h-4 text-accent-fg" aria-hidden="true" />
                                  : <Square className="w-4 h-4 text-fg-subtle" aria-hidden="true" />}
                              </span>
                              {body}
                            </li>
                          ) : (
                            <li key={index} className="flex items-start gap-3 px-3 py-2.5">{body}</li>
                          );
                        })}
                      </ul>
                      {group.items.length > SHOWN && (
                        <div className="px-3 py-2 border-t border-line">
                          <Button size="xs" variant="ghost" onClick={() => toggle(setExpandedAll, group.id)}>
                            {showAll ? 'Show fewer' : `Show all ${group.items.length}`}
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              );
            })}

            {selected.size > 0 && (
              <div className="sticky bottom-4 flex flex-col gap-2">
                <Button size="lg" variant="primary" loading={planning === 'ai'} disabled={planning !== null} onClick={planSelected}
                  icon={<Wrench className="w-4 h-4" />} className="self-start shadow-lg">
                  {planning === 'ai' ? 'Preparing fixes…' : `Prepare fixes for ${selected.size}`}
                </Button>
                {planning === 'ai' && (
                  <p className="text-sm text-fg-muted px-1" role="status">The AI is proposing small edits. You’ll see each one before anything changes.</p>
                )}
              </div>
            )}
          </div>
        )}

        {review && (
          <FixReview
            previews={review.previews}
            skipped={review.skipped}
            summary={review.summary}
            busy={applying}
            onApply={applyReview}
            onCancel={() => setReview(null)}
            onOpenPage={onOpenPage}
          />
        )}

        <div ref={snapshotsPanelRef}>
          <SnapshotsPanel key={snapshotsKey} />
        </div>
      </div>
    </div>
  );
};

export default LintView;
