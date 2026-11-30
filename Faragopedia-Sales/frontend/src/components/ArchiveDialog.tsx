import React, { useEffect, useState } from 'react';
import { Archive, Link2Off, Link2, Loader2 } from 'lucide-react';
import { Dialog, Button, cn } from './ui';
import { API_BASE } from '../config';

type Props = {
  /** Pages to archive, e.g. ['events/old-show.md']. */
  paths: string[];
  /** Display name for a page path. */
  labelFor: (path: string) => string;
  busy?: boolean;
  /** unlink: turn links to these pages into plain text (restore can put them back). */
  onConfirm: (unlink: boolean) => void;
  onCancel: () => void;
};

const SHOWN = 6;

/**
 * Archive confirmation that shows what links to the page(s) and offers to unlink them
 * (roadmap 12 part 1b). Unlink is the default: each link becomes plain text and the
 * sentence stays, so nothing is lost and Lint has no dead links to report.
 */
const ArchiveDialog: React.FC<Props> = ({ paths, labelFor, busy = false, onConfirm, onCancel }) => {
  const [sources, setSources] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [unlink, setUnlink] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE}/pages/backlinks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths }),
    })
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then((data: Record<string, string[]>) => {
        if (!cancelled) setSources(Array.from(new Set(Object.values(data).flat())).sort());
      })
      .catch(() => { if (!cancelled) { setFailed(true); setSources([]); } });
    return () => { cancelled = true; };
  }, [paths]);

  const single = paths.length === 1;
  const title = single ? `Archive '${labelFor(paths[0])}'?` : `Archive ${paths.length} pages?`;
  const hasLinks = !!sources && sources.length > 0;

  const option = (value: boolean, icon: React.ReactNode, label: string, hint: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={unlink === value}
      onClick={() => setUnlink(value)}
      className={cn(
        'focus-ring w-full text-left flex items-start gap-2.5 p-2.5 rounded-control border transition-colors',
        unlink === value ? 'border-accent bg-accent-soft/60' : 'border-line hover:bg-surface-muted',
      )}
    >
      <span className={cn('mt-0.5 shrink-0', unlink === value ? 'text-accent-fg' : 'text-fg-subtle')}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-fg">{label}</span>
        <span className="block text-xs text-fg-muted mt-0.5">{hint}</span>
      </span>
    </button>
  );

  return (
    <Dialog
      open
      onClose={onCancel}
      size="md"
      title={title}
      icon={<Archive className="w-4 h-4" />}
      iconTone="danger"
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button variant="danger" onClick={() => onConfirm(hasLinks && unlink)} loading={busy}
            disabled={sources === null} data-autofocus>
            Archive
          </Button>
        </>
      }
    >
      <p className="text-sm text-fg-muted leading-relaxed">You can restore {single ? 'it' : 'them'} from the Archive view.</p>

      {sources === null && (
        <p className="flex items-center gap-2 text-sm text-fg-muted mt-3" role="status">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Checking what links here…
        </p>
      )}

      {failed && (
        <p className="text-sm text-amber-700 dark:text-amber-400 mt-3">
          Couldn't check what links here. Archiving will leave any links as they are.
        </p>
      )}

      {sources && !failed && sources.length === 0 && (
        <p className="text-sm text-fg-muted mt-3">Nothing else links to {single ? 'it' : 'these pages'}.</p>
      )}

      {hasLinks && (
        <div className="mt-3 space-y-3">
          <div>
            <p className="text-sm text-fg">
              {sources!.length} page{sources!.length === 1 ? ' links' : 's link'} to {single ? 'it' : 'these pages'}:
            </p>
            <ul className="mt-1.5 text-sm text-fg-muted space-y-0.5">
              {sources!.slice(0, SHOWN).map(s => (
                <li key={s} className="truncate">· {labelFor(s)} <span className="text-fg-subtle">({s.split('/')[0]})</span></li>
              ))}
              {sources!.length > SHOWN && <li className="text-fg-subtle">and {sources!.length - SHOWN} more</li>}
            </ul>
          </div>
          <div role="radiogroup" aria-label="What to do with the links" className="space-y-1.5">
            {option(true, <Link2Off className="w-4 h-4" />, 'Unlink (recommended)',
              'Each link becomes plain text and the sentence stays. Restoring can put the links back.')}
            {option(false, <Link2 className="w-4 h-4" />, 'Leave the links',
              'They stay as they are and show up as broken links in Lint.')}
          </div>
        </div>
      )}
    </Dialog>
  );
};

export default ArchiveDialog;
