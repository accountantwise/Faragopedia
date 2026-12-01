import { Button, IconButton } from './ui';
import React, { useState, useEffect, useCallback } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, Trash2, Loader2 } from 'lucide-react';
import { API_BASE } from '../config';

interface Snapshot {
  id: string;
  label: string;
  created_at: string;
  file_count: number;
}

const SnapshotsPanel: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null);
  const [actionInProgress, setActionInProgress] = useState<string | null>(null);

  const fetchSnapshots = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/snapshots`);
      if (!res.ok) throw new Error('Failed to load snapshots');
      setSnapshots(await res.json());
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) fetchSnapshots();
  }, [open, fetchSnapshots]);

  const restoreSnapshot = async (id: string) => {
    setActionInProgress(id);
    setConfirmRestore(null);
    try {
      const res = await fetch(`${API_BASE}/snapshots/${id}/restore`, { method: 'POST' });
      if (!res.ok) throw new Error('Restore failed');
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setActionInProgress(null);
    }
  };

  const deleteSnapshot = async (id: string) => {
    setActionInProgress(id);
    try {
      const res = await fetch(`${API_BASE}/snapshots/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      setSnapshots(prev => prev.filter(s => s.id !== id));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setActionInProgress(null);
    }
  };

  return (
    <div className="mt-10 border border-line rounded-surface overflow-hidden">
      <button
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="focus-ring w-full flex items-center justify-between px-4 h-12 bg-surface-muted hover:bg-surface-muted/70 transition-colors text-sm font-semibold text-fg"
      >
        <span>Snapshots</span>
        {open ? <ChevronDown className="w-4 h-4 text-fg-muted" /> : <ChevronRight className="w-4 h-4 text-fg-muted" />}
      </button>

      {open && (
        <div className="p-3 bg-surface">
          {loading && (
            <div className="flex items-center gap-2 text-fg-muted text-sm px-1 py-1" role="status">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading snapshots…
            </div>
          )}

          {error && (
            <p className="text-danger-fg text-sm px-1">{error}</p>
          )}

          {!loading && snapshots.length === 0 && (
            <p className="text-fg-muted text-sm px-1 py-1">No snapshots yet. One is saved automatically before lint fixes are applied.</p>
          )}

          {snapshots.length > 0 && (
            <ul className="divide-y divide-line">
              {snapshots.map(snap => (
                <li key={snap.id} className="flex flex-wrap items-center justify-between gap-2 px-1 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-fg truncate">{snap.label}</p>
                    <p className="text-xs text-fg-muted tabular-nums">{new Date(snap.created_at).toLocaleString()} · {snap.file_count} files</p>
                  </div>
                  <div className="flex items-center gap-1">
                    {confirmRestore === snap.id ? (
                      <>
                        <span className="text-sm text-amber-700 dark:text-amber-400 font-medium mr-1">Overwrite the current knowledge base?</span>
                        <Button size="sm" variant="ghost" onClick={() => setConfirmRestore(null)}>Cancel</Button>
                        <Button size="sm" variant="primary" onClick={() => restoreSnapshot(snap.id)}>Yes, restore</Button>
                      </>
                    ) : (
                      <>
                        <Button size="sm" variant="secondary" loading={actionInProgress === snap.id}
                          onClick={() => setConfirmRestore(snap.id)} icon={<RotateCcw className="w-3.5 h-3.5" />}>Restore</Button>
                        <IconButton label="Delete snapshot" size="sm" variant="danger" tooltipSide="left"
                          disabled={actionInProgress === snap.id} onClick={() => deleteSnapshot(snap.id)} icon={<Trash2 className="w-3.5 h-3.5" />} />
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

export default SnapshotsPanel;
