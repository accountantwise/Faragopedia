import React, { useState, useEffect, useRef } from 'react';
import { FileText, FileCheck, RotateCcw, Trash2, Loader2, Archive, X, Link2, Info } from 'lucide-react';

import { API_BASE } from '../config';
import { formatPageName } from '../utils/formatPageName';
import { Button, IconButton, Dialog, Checkbox } from './ui';
import ErrorToast from './ErrorToast';

const ArchiveView: React.FC = () => {
  const [archivedPages, setArchivedPages] = useState<string[]>([]);
  const [archivedSources, setArchivedSources] = useState<string[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [bulkLoading, setBulkLoading] = useState<boolean>(false);
  // Archived pages whose links were turned into plain text: restoring can put them back.
  const [unlinked, setUnlinked] = useState<Record<string, { page: string; links: number; pages: number }>>({});
  const [restorePrompt, setRestorePrompt] = useState<{ kind: 'single'; filename: string } | { kind: 'bulk' } | null>(null);
  const [relink, setRelink] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const totalItems = archivedPages.length + archivedSources.length;
  const allSelected = selectedItems.size === totalItems && totalItems > 0;
  const someSelected = selectedItems.size > 0 && !allSelected;

  const selectAllRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchArchivedItems();
  }, []);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

  const fetchArchivedItems = async () => {
    try {
      setLoading(true);
      const [pagesRes, sourcesRes, unlinkedRes] = await Promise.all([
        fetch(`${API_BASE}/archive/pages`),
        fetch(`${API_BASE}/archive/sources`),
        fetch(`${API_BASE}/archive/unlinked`).catch(() => null),
      ]);
      if (unlinkedRes?.ok) setUnlinked(await unlinkedRes.json());

      if (!pagesRes.ok || !sourcesRes.ok) throw new Error('Failed to fetch archived items');

      const pages = await pagesRes.json();
      const sources = await sourcesRes.json();

      setArchivedPages(pages);
      setArchivedSources(sources);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const toggleItem = (key: string) => {
    setSelectedItems(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const toggleAll = () => {
    if (allSelected) {
      setSelectedItems(new Set());
    } else {
      setSelectedItems(new Set<string>([
        ...archivedPages.map(p => `page:${p}`),
        ...archivedSources.map(s => `source:${s}`),
      ]));
    }
  };

  const clearSelection = () => setSelectedItems(new Set());

  const relinkNotice = (relinked: number, notRelinked: number) => {
    if (notRelinked > 0) {
      setNotice(`Put back ${relinked} link${relinked === 1 ? '' : 's'}. ${notRelinked} couldn't be put back because those lines have changed since; add them by hand if you still want them.`);
    } else if (relinked > 0) {
      setNotice(`Put back ${relinked} link${relinked === 1 ? '' : 's'}.`);
    }
  };

  const selectedPagesWithLinks = () =>
    Array.from(selectedItems).filter(k => k.startsWith('page:') && unlinked[k.slice('page:'.length)]);

  const handleBulkRestore = () => {
    if (selectedPagesWithLinks().length > 0) {
      setRelink(true);
      setRestorePrompt({ kind: 'bulk' });
    } else {
      doBulkRestore(false);
    }
  };

  const doBulkRestore = async (withRelink: boolean) => {
    setRestorePrompt(null);
    setBulkLoading(true);
    const items = Array.from(selectedItems);
    const pages = items.filter(k => k.startsWith('page:')).map(k => k.slice('page:'.length));
    const sources = items.filter(k => k.startsWith('source:')).map(k => k.slice('source:'.length));
    try {
      const res = await fetch(`${API_BASE}/archive/bulk/restore?relink=${withRelink}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pages, sources }),
      });
      const data = await res.json();
      if (data.errors?.length) setError(`${data.errors.length} of ${items.length} items failed to restore.`);
      if (withRelink) relinkNotice(data.relinked ?? 0, data.not_relinked ?? 0);
      clearSelection();
      await fetchArchivedItems();
    } catch {
      setError('Failed to restore selected items');
    } finally {
      setBulkLoading(false);
    }
  };

  const handleBulkDelete = async () => {
    if (!window.confirm(`Permanently delete ${selectedItems.size} item${selectedItems.size === 1 ? '' : 's'}? This cannot be undone.`)) return;
    setBulkLoading(true);
    const items = Array.from(selectedItems);
    const pages = items.filter(k => k.startsWith('page:')).map(k => k.slice('page:'.length));
    const sources = items.filter(k => k.startsWith('source:')).map(k => k.slice('source:'.length));
    try {
      const res = await fetch(`${API_BASE}/archive/bulk/permanent`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pages, sources }),
      });
      const data = await res.json();
      if (data.errors?.length) setError(`${data.errors.length} of ${items.length} items failed to delete.`);
      clearSelection();
      await fetchArchivedItems();
    } catch {
      setError('Failed to delete selected items');
    } finally {
      setBulkLoading(false);
    }
  };

  const handleRestore = (filename: string, type: 'page' | 'source') => {
    if (type === 'page' && unlinked[filename]) {
      setRelink(true);
      setRestorePrompt({ kind: 'single', filename });
    } else {
      doRestore(filename, type, false);
    }
  };

  const doRestore = async (filename: string, type: 'page' | 'source', withRelink: boolean) => {
    setRestorePrompt(null);
    setActionLoading(`${type}-restore-${filename}`);
    try {
      // Pages use a path param (subdir/file.md) so no encoding; sources are flat filenames
      const endpoint = type === 'page'
        ? `/archive/pages/${filename}/restore?relink=${withRelink}`
        : `/archive/sources/${encodeURIComponent(filename)}/restore`;
      const response = await fetch(`${API_BASE}${endpoint}`, { method: 'POST' });
      if (!response.ok) throw new Error(`Failed to restore ${type}`);
      if (withRelink) {
        const data = await response.json();
        relinkNotice(data.relinked ?? 0, data.not_relinked ?? 0);
      }
      await fetchArchivedItems();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setActionLoading(null);
    }
  };

  const handleDeletePermanent = async (filename: string, type: 'page' | 'source') => {
    if (!window.confirm(`Are you sure you want to PERMANENTLY delete this ${type}? This cannot be undone.`)) return;
    
    setActionLoading(`${type}-delete-${filename}`);
    try {
      const endpoint = type === 'page' ? `/archive/pages/${filename}/permanent` : `/archive/sources/${encodeURIComponent(filename)}/permanent`;
      const response = await fetch(`${API_BASE}${endpoint}`, { method: 'DELETE' });
      if (!response.ok) throw new Error(`Failed to delete ${type}`);
      await fetchArchivedItems();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setActionLoading(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-fg-muted" role="status">
        <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading archive…
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      {selectedItems.size > 0 && (
        <div className="shrink-0 bg-surface-raised border-b border-line px-4 sm:px-6 h-14 flex items-center justify-between gap-2">
          <span className="text-ui font-medium text-fg tabular-nums" aria-live="polite">
            {selectedItems.size} selected
          </span>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="primary" loading={bulkLoading} onClick={handleBulkRestore} icon={<RotateCcw className="w-3.5 h-3.5" />}>Restore</Button>
            <Button size="sm" variant="danger" disabled={bulkLoading} onClick={handleBulkDelete} icon={<Trash2 className="w-3.5 h-3.5" />}>
              <span className="hidden sm:inline">Delete permanently</span><span className="sm:hidden">Delete</span>
            </Button>
            <IconButton label="Clear selection" size="sm" tooltip={false} onClick={clearSelection} icon={<X className="w-4 h-4" />} />
          </div>
        </div>
      )}
    <div className="flex-grow overflow-y-auto px-4 py-5 sm:px-8 sm:py-8 max-w-6xl mx-auto w-full">
      {notice && (
        <div className="mb-5 flex items-start gap-2.5 p-3 rounded-surface border border-line bg-surface-muted text-sm text-fg" role="status">
          <Info className="w-4 h-4 mt-0.5 shrink-0 text-accent-fg" aria-hidden="true" />
          <p className="flex-1">{notice}</p>
          <IconButton label="Dismiss" size="sm" tooltip={false} onClick={() => setNotice(null)} icon={<X className="w-3.5 h-3.5" />} />
        </div>
      )}

      {restorePrompt && (() => {
        const keys = restorePrompt.kind === 'single' ? [restorePrompt.filename]
          : selectedPagesWithLinks().map(k => k.slice('page:'.length));
        const links = keys.reduce((n, k) => n + (unlinked[k]?.links ?? 0), 0);
        const pages = keys.reduce((n, k) => n + (unlinked[k]?.pages ?? 0), 0);
        const confirm = () => (restorePrompt.kind === 'single'
          ? doRestore(restorePrompt.filename, 'page', relink)
          : doBulkRestore(relink));
        return (
          <Dialog
            open
            onClose={() => setRestorePrompt(null)}
            size="sm"
            title={restorePrompt.kind === 'single'
              ? `Restore '${formatPageName(restorePrompt.filename).replace(/-/g, ' ')}'?`
              : `Restore ${selectedItems.size} item${selectedItems.size === 1 ? '' : 's'}?`}
            icon={<RotateCcw className="w-4 h-4" />}
            iconTone="accent"
            footer={
              <>
                <Button variant="ghost" onClick={() => setRestorePrompt(null)}>Cancel</Button>
                <Button variant="primary" onClick={confirm} data-autofocus>Restore</Button>
              </>
            }
          >
            <p className="text-sm text-fg-muted leading-relaxed">
              When {keys.length === 1 ? 'this page was' : 'these pages were'} archived, {links} link{links === 1 ? '' : 's'} on {pages} page{pages === 1 ? '' : 's'} became plain text.
            </p>
            <label className="mt-3 flex items-start gap-2.5 text-sm text-fg cursor-pointer">
              <Checkbox checked={relink} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setRelink(e.target.checked)} className="mt-0.5" />
              <span>
                Put the links back
                <span className="block text-xs text-fg-muted mt-0.5">Only lines that haven't changed since are touched.</span>
              </span>
            </label>
          </Dialog>
        );
      })()}

      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 shrink-0 bg-amber-100 dark:bg-amber-900/30 rounded-surface text-amber-600 dark:text-amber-400 flex items-center justify-center">
          <Archive className="w-5 h-5" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold text-fg tracking-tight">Archive</h1>
          <p className="text-sm text-fg-muted">Restore archived pages and sources, or delete them for good.</p>
        </div>
      </div>

      {totalItems > 0 && (
        <label className={`inline-flex items-center gap-2 mb-5 text-sm select-none ${bulkLoading ? 'cursor-not-allowed opacity-50' : 'cursor-pointer text-fg-muted hover:text-fg'}`}>
          <input
            ref={selectAllRef}
            type="checkbox"
            checked={allSelected}
            onChange={toggleAll}
            disabled={bulkLoading}
            className="w-4 h-4 accent-blue-600 cursor-pointer disabled:cursor-not-allowed"
          />
          {allSelected ? 'Deselect all' : 'Select all'}
        </label>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Archived Wiki Pages */}
        <section>
          <h2 className="text-sm font-semibold text-fg mb-3 flex items-center gap-2">
            <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            Archived wiki pages
            <span className="text-xs font-normal text-fg-subtle tabular-nums">{archivedPages.length}</span>
          </h2>
          {archivedPages.length === 0 ? (
            <div className="border border-dashed border-line rounded-surface px-4 py-8 text-center text-sm text-fg-muted">
              No archived pages.
            </div>
          ) : (
            <ul className="border border-line rounded-surface divide-y divide-line overflow-hidden">
              {archivedPages.map((page) => (
                <li key={page} className="px-3 min-h-11 py-1.5 flex items-center justify-between gap-2 bg-surface hover:bg-surface-muted transition-colors">
                  <label className="flex items-center gap-3 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedItems.has(`page:${page}`)}
                      onChange={() => toggleItem(`page:${page}`)}
                      disabled={bulkLoading}
                      className="w-4 h-4 accent-blue-600 flex-shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm text-fg truncate">{formatPageName(page).replace(/-/g, ' ')}</span>
                      <span className="block text-xs text-fg-subtle truncate">
                        {page.split('/')[0]}
                        {unlinked[page] && (
                          <span className="inline-flex items-center gap-1 ml-2 align-middle">
                            <Link2 className="w-3 h-3" aria-hidden="true" />
                            {unlinked[page].links} link{unlinked[page].links === 1 ? '' : 's'} can be put back
                          </span>
                        )}
                      </span>
                    </span>
                  </label>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <IconButton label="Restore" size="sm" tooltipSide="left" variant="accent"
                      disabled={(!!actionLoading && actionLoading !== `page-restore-${page}`) || bulkLoading}
                      loading={actionLoading === `page-restore-${page}`}
                      onClick={() => handleRestore(page, 'page')} icon={<RotateCcw className="w-3.5 h-3.5" />} />
                    <IconButton label="Delete permanently" size="sm" tooltipSide="left" variant="danger"
                      disabled={(!!actionLoading && actionLoading !== `page-delete-${page}`) || bulkLoading}
                      loading={actionLoading === `page-delete-${page}`}
                      onClick={() => handleDeletePermanent(page, 'page')} icon={<Trash2 className="w-3.5 h-3.5" />} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Archived Sources */}
        <section>
          <h2 className="text-sm font-semibold text-fg mb-3 flex items-center gap-2">
            <FileCheck className="w-4 h-4 text-green-600 dark:text-green-400" aria-hidden="true" />
            Archived sources
            <span className="text-xs font-normal text-fg-subtle tabular-nums">{archivedSources.length}</span>
          </h2>
          {archivedSources.length === 0 ? (
            <div className="border border-dashed border-line rounded-surface px-4 py-8 text-center text-sm text-fg-muted">
              No archived sources.
            </div>
          ) : (
            <ul className="border border-line rounded-surface divide-y divide-line overflow-hidden">
              {archivedSources.map((source) => (
                <li key={source} className="px-3 min-h-11 py-1.5 flex items-center justify-between gap-2 bg-surface hover:bg-surface-muted transition-colors">
                  <label className="flex items-center gap-3 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedItems.has(`source:${source}`)}
                      onChange={() => toggleItem(`source:${source}`)}
                      disabled={bulkLoading}
                      className="w-4 h-4 accent-blue-600 flex-shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    />
                    <span className="text-sm text-fg truncate">{source}</span>
                  </label>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <IconButton label="Restore" size="sm" tooltipSide="left" variant="accent"
                      disabled={(!!actionLoading && actionLoading !== `source-restore-${source}`) || bulkLoading}
                      loading={actionLoading === `source-restore-${source}`}
                      onClick={() => handleRestore(source, 'source')} icon={<RotateCcw className="w-3.5 h-3.5" />} />
                    <IconButton label="Delete permanently" size="sm" tooltipSide="left" variant="danger"
                      disabled={(!!actionLoading && actionLoading !== `source-delete-${source}`) || bulkLoading}
                      loading={actionLoading === `source-delete-${source}`}
                      onClick={() => handleDeletePermanent(source, 'source')} icon={<Trash2 className="w-3.5 h-3.5" />} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {error && (
        <ErrorToast message={error} onDismiss={() => setError(null)} />
      )}
    </div>
    </div>
  );
};

export default ArchiveView;
