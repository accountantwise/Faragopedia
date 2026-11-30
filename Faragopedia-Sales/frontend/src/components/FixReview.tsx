import React, { useMemo, useState } from 'react';
import { Wrench } from 'lucide-react';
import { Dialog, Button, cn } from './ui';

export interface FixEdit {
  op: 'set_field' | 'replace_text' | 'retarget_link' | 'remove_link' | 'create_page';
  page: string;
  field?: string;
  value?: string;
  old?: string;
  new?: string;
  target?: string;
  new_target?: string;
  content?: string;
  reason?: string;
  finding?: number;
}

export interface EditPreview {
  edit: FixEdit;
  ok: boolean;
  error: string;
  diff: string[];
}

type Props = {
  previews: EditPreview[];
  /** Findings the fixer couldn't handle, with the reason. */
  skipped?: string[];
  summary?: string;
  busy?: boolean;
  /** Indexes into `previews` of the edits to apply. */
  onApply: (indexes: number[]) => void;
  onCancel: () => void;
  onOpenPage?: (path: string) => void;
};

const OP_LABEL: Record<FixEdit['op'], string> = {
  set_field: 'Set field',
  replace_text: 'Change text',
  retarget_link: 'Fix link',
  remove_link: 'Make plain text',
  create_page: 'New page',
};
const DIFF_LINES = 10;

const Diff: React.FC<{ lines: string[] }> = ({ lines }) => {
  const [all, setAll] = useState(false);
  const shown = all ? lines : lines.slice(0, DIFF_LINES);
  return (
    <div className="mt-1.5 rounded-control border border-line overflow-hidden">
      <pre className="text-xs leading-relaxed font-mono overflow-x-auto max-h-72">
        {shown.map((l, i) => {
          const sign = l[0];
          return (
            <div
              key={i}
              className={cn(
                'px-2 whitespace-pre-wrap break-words',
                sign === '+' && 'bg-green-50 text-green-800 dark:bg-green-900/20 dark:text-green-300',
                sign === '-' && 'bg-red-50 text-red-800 dark:bg-red-900/20 dark:text-red-300 line-through decoration-red-400/60',
                sign !== '+' && sign !== '-' && 'text-fg-subtle',
              )}
            >
              {l === '…' ? '…' : `${sign === ' ' ? ' ' : sign} ${l.slice(1)}`}
            </div>
          );
        })}
      </pre>
      {lines.length > DIFF_LINES && (
        <div className="border-t border-line px-1 py-0.5">
          <Button size="xs" variant="ghost" onClick={() => setAll(a => !a)}>
            {all ? 'Show less' : `Show all ${lines.length} lines`}
          </Button>
        </div>
      )}
    </div>
  );
};

/**
 * Review proposed lint fixes before anything is written (roadmap 12 part 2). Each edit
 * shows exactly what it changes; untick any you don't want. Edits that can't apply are
 * listed with the reason and can't be ticked.
 */
const FixReview: React.FC<Props> = ({ previews, skipped = [], summary, busy = false, onApply, onCancel, onOpenPage }) => {
  const [chosen, setChosen] = useState<Set<number>>(
    () => new Set(previews.map((p, i) => (p.ok ? i : -1)).filter(i => i >= 0)),
  );

  const byPage = useMemo(() => {
    const m = new Map<string, number[]>();
    previews.forEach((p, i) => m.set(p.edit.page, [...(m.get(p.edit.page) || []), i]));
    return Array.from(m.entries());
  }, [previews]);

  const okCount = previews.filter(p => p.ok).length;
  const toggle = (i: number) => setChosen(prev => {
    const next = new Set(prev);
    next.has(i) ? next.delete(i) : next.add(i);
    return next;
  });

  return (
    <Dialog
      open
      onClose={onCancel}
      dismissible={!busy}
      size="lg"
      title="Review the fixes"
      description={summary || `${okCount} edit${okCount === 1 ? '' : 's'} ready. Nothing has changed yet.`}
      icon={<Wrench className="w-4 h-4" />}
      footer={
        <>
          <span className="mr-auto text-xs text-fg-subtle">A snapshot is saved first.</span>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button variant="success" loading={busy} disabled={chosen.size === 0}
            onClick={() => onApply(Array.from(chosen).sort((a, b) => a - b))} data-autofocus>
            {chosen.size === 0 ? 'Apply' : `Apply ${chosen.size} edit${chosen.size === 1 ? '' : 's'}`}
          </Button>
        </>
      }
    >
      {previews.length === 0 && (
        <p className="text-sm text-fg-muted">No edits were proposed.</p>
      )}

      {okCount > 1 && (
        <div className="flex justify-end -mt-1 mb-1">
          <Button size="xs" variant="ghost" disabled={busy}
            onClick={() => setChosen(chosen.size === okCount ? new Set() : new Set(previews.map((p, i) => (p.ok ? i : -1)).filter(i => i >= 0)))}>
            {chosen.size === okCount ? 'Untick all' : 'Tick all'}
          </Button>
        </div>
      )}

      <div className="space-y-4">
        {byPage.map(([page, idxs]) => (
          <section key={page}>
            {onOpenPage && previews[idxs[0]].edit.op !== 'create_page' ? (
              <button onClick={() => onOpenPage(page)}
                className="focus-ring rounded-sm text-xs font-mono text-accent-fg hover:underline break-all text-left">
                {page.replace(/\.md$/, '')}
              </button>
            ) : (
              <span className="text-xs font-mono text-fg-muted break-all">{page.replace(/\.md$/, '')}</span>
            )}
            <ul className="mt-1 space-y-2">
              {idxs.map(i => {
                const p = previews[i];
                return (
                  <li key={i} className={cn('rounded-control border p-2', p.ok ? 'border-line' : 'border-amber-300 dark:border-amber-800/60')}>
                    <label className={cn('flex items-start gap-2 text-sm', p.ok && !busy ? 'cursor-pointer' : 'cursor-not-allowed')}>
                      <input
                        type="checkbox"
                        checked={chosen.has(i)}
                        disabled={!p.ok || busy}
                        onChange={() => toggle(i)}
                        className="mt-0.5 w-4 h-4 accent-blue-600 cursor-pointer disabled:cursor-not-allowed shrink-0"
                      />
                      <span className="min-w-0">
                        <span className="font-medium text-fg">{OP_LABEL[p.edit.op] || p.edit.op}</span>
                        {p.edit.reason && <span className="text-fg-muted"> · {p.edit.reason}</span>}
                        {!p.ok && (
                          <span className="block text-xs text-amber-700 dark:text-amber-400 mt-0.5">Can’t apply: {p.error}</span>
                        )}
                      </span>
                    </label>
                    {p.ok && p.diff.length > 0 && <Diff lines={p.diff} />}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      {skipped.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-medium text-fg">Not fixed</p>
          <ul className="mt-1 text-sm text-fg-muted space-y-1 list-disc pl-5">
            {skipped.map((s, i) => <li key={i}>{s}</li>)}
          </ul>
        </div>
      )}
    </Dialog>
  );
};

export default FixReview;
