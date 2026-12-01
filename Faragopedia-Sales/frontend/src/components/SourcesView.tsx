import React, { useState, useEffect, useRef, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { FileText, ChevronRight, Loader2, FileCheck, Trash2, Download, ArrowLeft, ArrowRight, Plus, Database, MoreVertical, X, Search, ListChecks } from 'lucide-react';

import { API_BASE } from '../config';
import { Fab, Button, IconButton, Badge, ActionMenu, ActionMenuItem } from './ui';
import { useOperationToasts } from '../OperationToastContext';
import ErrorToast from './ErrorToast';
import AddSourcesModal from './AddSourcesModal';
import ConfirmDialog from './ConfirmDialog';

type SourceEntry = {
  filename: string;
  display_name: string;
  tags: string[];
  metadata: { ingested: boolean; upload_date: string | null };
};

type Props = {
  sourcesMetadata: Record<string, { ingested: boolean; ingested_at: string | null; tags: string[] }>;
};

const SourcesView: React.FC<Props> = ({ sourcesMetadata }) => {
  const [sources, setSources] = useState<string[]>([]);
  const [selectedSource, setSelectedSource] = useState<string | null>(null);
  const [content, setContent] = useState<string | null>(null);
  const [historyStack, setHistoryStack] = useState<string[]>([]);
  const [forwardStack, setForwardStack] = useState<string[]>([]);
  const [ingesting, setIngesting] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);

  const [loading, setLoading] = useState<boolean>(true);
  const [contentLoading, setContentLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Search and tags state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sourceIndex, setSourceIndex] = useState<SourceEntry[]>([]);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [sourceTags, setSourceTags] = useState<string[]>([]);
  const [tagVocabulary, setTagVocabulary] = useState<string[]>([]);
  const [addingTag, setAddingTag] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');
  const [isBulkMode, setIsBulkMode] = useState(false);

  // Resizable sidebar state
  const [sidebarWidth, setSidebarWidth] = useState<number>(256);
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  // Polling refs for async source ingestion
  const pollingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Mobile/Tablet responsive states
  const [isDesktop, setIsDesktop] = useState(window.innerWidth >= 1024);
  const [showMobileList, setShowMobileList] = useState(true);
  const [showActionMenu, setShowActionMenu] = useState(false);

  const { startIngest, failIngest } = useOperationToasts();

  const stopPolling = () => {
    if (pollingIntervalRef.current) { clearInterval(pollingIntervalRef.current); pollingIntervalRef.current = null; }
    if (pollingTimeoutRef.current) { clearTimeout(pollingTimeoutRef.current); pollingTimeoutRef.current = null; }
  };

  const startPolling = (knownCount: number) => {
    stopPolling();
    pollingIntervalRef.current = setInterval(async () => {
      try {
        const res = await fetch(`${API_BASE}/sources`);
        if (!res.ok) return;
        const data: string[] = await res.json();
        if (data.length > knownCount) {
          stopPolling();
          fetchSources();
          fetchSourceIndex();
        }
      } catch {}
    }, 4000);
    // Safety valve — stop polling after 90 seconds regardless
    pollingTimeoutRef.current = setTimeout(stopPolling, 90000);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    dragRef.current = { startX: e.clientX, startWidth: sidebarWidth };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (!dragRef.current) return;
    const { startX, startWidth } = dragRef.current;
    const newWidth = Math.min(Math.max(200, startWidth + (e.clientX - startX)), 800);
    setSidebarWidth(newWidth);
  }, []);

  const handleMouseUp = useCallback(() => {
    if (dragRef.current) {
      dragRef.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    }
  }, []);

  useEffect(() => {
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    
    // Track window resizes for responsive layout
    const handleResize = () => setIsDesktop(window.innerWidth >= 1024);
    window.addEventListener('resize', handleResize);
    
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('resize', handleResize);
      stopPolling();
    };
  }, [handleMouseMove, handleMouseUp]);

  useEffect(() => {
    if (!selectedSource) { setSourceTags([]); return; }
    const entry = sourceIndex.find(s => s.filename === selectedSource);
    setSourceTags(entry?.tags ?? []);
  }, [selectedSource, sourceIndex]);

  useEffect(() => {
    fetchSources();
    fetchSourceIndex();
    fetchTagVocabulary();
  }, []);

  const toggleSelection = (filename: string) => {
    setSelectedItems(prev => {
      const next = new Set(prev);
      if (next.has(filename)) next.delete(filename); else next.add(filename);
      return next;
    });
  };

  const selectAll = () => {
    // Select based on current search results if searching, otherwise all sources
    const visible = searchResults ? searchResults.map(s => s.filename) : sources;
    setSelectedItems(new Set(visible));
  };

  const clearSelection = () => { setSelectedItems(new Set()); setIsBulkMode(false); };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') clearSelection();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const parseFrontmatter = (text: string) => {
    const match = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (match) {
      const frontmatterText = match[1];
      const restContent = match[2];
      const tags: {key: string, value: string}[] = [];
      frontmatterText.split('\n').forEach(line => {
        const colonIdx = line.indexOf(':');
        if (colonIdx > -1) {
          const key = line.substring(0, colonIdx).trim();
          const val = line.substring(colonIdx + 1).trim();
          if (key && val) tags.push({ key, value: val });
        }
      });
      return { tags, content: restContent };
    }
    return { tags: [], content: text };
  };

  const fetchSources = async () => {
    try {
      setLoading(true);
      const response = await fetch(`${API_BASE}/sources`);
      if (!response.ok) throw new Error('Failed to fetch sources');
      const data = await response.json();
      setSources(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchSourceIndex = async () => {
    try {
      const res = await fetch(`${API_BASE}/search/index`);
      if (!res.ok) return;
      const data = await res.json();
      setSourceIndex(data.sources || []);
    } catch {}
  };

  const fetchTagVocabulary = async () => {
    try {
      const res = await fetch(`${API_BASE}/tags`);
      if (!res.ok) return;
      const data: Record<string, number> = await res.json();
      setTagVocabulary(Object.keys(data).sort());
    } catch {}
  };

  const fetchSourceContent = async (filename: string, addToHistory: boolean = true) => {
    try {
      setContentLoading(true);
      
      if (addToHistory && selectedSource && selectedSource !== filename) {
        setHistoryStack(prev => [...prev, selectedSource]);
        setForwardStack([]);
      }

      setSelectedSource(filename);
      
      const response = await fetch(`${API_BASE}/sources/${encodeURIComponent(filename)}`);
      if (!response.ok) throw new Error('Failed to fetch source content');
      
      const data = await response.json();
      setContent(data.content);
      
      // Auto-switch away from list view on small screens
      setShowMobileList(false);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setContentLoading(false);
    }
  };

  const handleBack = () => {
    if (historyStack.length === 0) return;
    const previous = historyStack[historyStack.length - 1];
    setHistoryStack(prev => prev.slice(0, -1));
    if (selectedSource) setForwardStack(prev => [selectedSource, ...prev]);
    fetchSourceContent(previous, false);
  };

  const handleForward = () => {
    if (forwardStack.length === 0) return;
    const next = forwardStack[0];
    setForwardStack(prev => prev.slice(1));
    if (selectedSource) setHistoryStack(prev => [...prev, selectedSource]);
    fetchSourceContent(next, false);
  };

  const handleIngest = async () => {
    if (!selectedSource) return;
    try {
      setIngesting(selectedSource);
      startIngest([selectedSource]);
      const response = await fetch(`${API_BASE}/sources/${encodeURIComponent(selectedSource)}/ingest`, {
        method: 'POST'
      });
      if (!response.ok) {
        failIngest(selectedSource);
        throw new Error('Failed to start ingestion');
      }
      // Completion detected by App.tsx metadata poll
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIngesting(null);
    }
  };

  const handleDelete = async () => {
    if (!selectedSource) return;
    if (!window.confirm(`Move source '${selectedSource}' to archive?`)) return;

    try {
      setIsDeleting(true);
      const response = await fetch(`${API_BASE}/sources/${encodeURIComponent(selectedSource)}`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error('Failed to delete source');
      
      setSelectedSource(null);
      setContent(null);
      fetchSources();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDownload = () => {
    if (!selectedSource) return;
    window.open(`${API_BASE}/sources/${encodeURIComponent(selectedSource)}/download`);
  };

  const handleBulkIngest = async () => {
    const filenames = Array.from(selectedItems);
    try {
      startIngest(filenames);
      await fetch(`${API_BASE}/sources/bulk-ingest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filenames }),
      });
      clearSelection();
    } catch {
      filenames.forEach(f => failIngest(f));
      setError('Failed to start bulk ingestion');
    }
  };

  const handleBulkArchive = async () => {
    setShowConfirm(false);
    try {
      const res = await fetch(`${API_BASE}/sources/bulk`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filenames: Array.from(selectedItems) }),
      });
      const data = await res.json();
      if (data.errors?.length) {
        setError(`Failed to archive: ${data.errors.join(', ')}`);
      }
      clearSelection();
      fetchSources();
    } catch {
      setError('Failed to archive selected sources');
    }
  };

  const handleBulkDownloadSources = async () => {
    try {
      const res = await fetch(`${API_BASE}/sources/bulk-download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filenames: Array.from(selectedItems) }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.detail ?? 'Failed to download sources');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'sources-export.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      setError('Failed to download selected sources');
    }
  };

  const searchResults: SourceEntry[] | null = (() => {
    if (!searchQuery.trim()) return null;
    const q = searchQuery.toLowerCase();
    return sourceIndex.filter(src => {
      const matchesQuery =
        src.filename.toLowerCase().includes(q) ||
        src.tags.some(t => t.toLowerCase().includes(q));
      const matchesTags =
        tagFilter.length === 0 || tagFilter.every(t => src.tags.includes(t));
      return matchesQuery && matchesTags;
    });
  })();

  const resultTags: string[] = (() => {
    if (!searchResults) return [];
    const all = new Set<string>();
    searchResults.forEach(r => r.tags.forEach(t => all.add(t)));
    return Array.from(all).sort();
  })();

  const handleAddSourceTag = async (tag: string) => {
    const trimmed = tag.toLowerCase().trim();
    if (!trimmed || sourceTags.includes(trimmed) || !selectedSource) return;
    const newTags = [...sourceTags, trimmed];
    setSourceTags(newTags);
    setAddingTag(false);
    setNewTagInput('');
    try {
      await fetch(`${API_BASE}/sources/${encodeURIComponent(selectedSource)}/tags`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tags: newTags }),
      });
      fetchSourceIndex();
      fetchTagVocabulary();
    } catch { setSourceTags(sourceTags); }
  };

  const handleRemoveSourceTag = async (tag: string) => {
    if (!selectedSource) return;
    const newTags = sourceTags.filter(t => t !== tag);
    setSourceTags(newTags);
    try {
      await fetch(`${API_BASE}/sources/${encodeURIComponent(selectedSource)}/tags`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tags: newTags }),
      });
      fetchSourceIndex();
    } catch { setSourceTags(sourceTags); }
  };

  const bulkIcons = !isDesktop || sidebarWidth >= 340;

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-fg-muted" role="status">
        <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading sources…
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full relative">
      {/* Search bar */}
      <div className="border-b border-line bg-surface px-4 h-11 flex items-center gap-3">
        <Search className="w-4 h-4 text-fg-subtle shrink-0" aria-hidden="true" />
        <input
          type="search"
          value={searchQuery}
          onChange={e => { setSearchQuery(e.target.value); setTagFilter([]); }}
          placeholder="Search sources…"
          aria-label="Search sources"
          className="flex-1 bg-transparent text-sm text-fg placeholder:text-fg-subtle outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {searchResults && (
          <span className="text-xs text-fg-muted shrink-0 tabular-nums" aria-live="polite">
            {searchResults.length} result{searchResults.length !== 1 ? 's' : ''}
          </span>
        )}
        {searchQuery && (
          <IconButton label="Clear search" size="sm" tooltip={false} onClick={() => { setSearchQuery(''); setTagFilter([]); }} icon={<X className="w-4 h-4" />} />
        )}
      </div>

      <div className="flex flex-1 min-h-0 relative">
      {/* Sidebar - Source List */}
      <div 
        className={`border-r dark:border-gray-800 bg-white dark:bg-gray-900 flex flex-col flex-shrink-0 ${!isDesktop && !showMobileList ? 'hidden' : 'flex'} ${!isDesktop ? 'w-full' : ''}`}
        style={isDesktop ? { width: sidebarWidth } : undefined}
      >
        <div className="px-4 h-14 border-b border-line flex-shrink-0 flex items-center justify-between">
          <h2 className="text-base font-semibold text-fg">
            Sources
            {sources.length > 0 && <span className="ml-2 text-xs font-normal text-fg-subtle tabular-nums">{sources.length}</span>}
          </h2>
          <IconButton label="Add sources" variant="accent" onClick={() => setShowAddModal(true)} icon={<Plus className="w-4 h-4" />} />
        </div>
        
        {/* Bulk Action Toolbar - Now Sticky at Top */}
        {(selectedItems.size > 0 || isBulkMode) && (
          <div className="bg-surface-raised border border-line rounded-surface p-2 mt-2 mx-3 shadow-sm">
            <div className="flex items-center justify-between mb-2 pl-1">
              <span className="text-ui font-medium text-fg tabular-nums" aria-live="polite">{selectedItems.size} selected</span>
              <div className="flex items-center gap-1">
                <Button size="sm" variant="ghost" onClick={selectAll}>Select {searchResults ? 'matching' : 'all'}</Button>
                <IconButton label="Clear selection" size="sm" tooltip={false} onClick={clearSelection} icon={<X className="w-4 h-4" />} />
              </div>
            </div>
            {/* Icons only when there's room (same rule as the wiki page list). */}
            <div className={`grid gap-1 ${bulkIcons ? 'grid-cols-3' : 'grid-cols-[1fr_1.3fr_1fr]'}`}>
              <Button size={!isDesktop ? 'touch' : bulkIcons ? 'sm' : 'xs'} variant="primary" onClick={handleBulkIngest}
                icon={bulkIcons ? <Database className="w-3.5 h-3.5" /> : undefined}>Ingest</Button>
              <Button size={!isDesktop ? 'touch' : bulkIcons ? 'sm' : 'xs'} variant="secondary" onClick={handleBulkDownloadSources}
                icon={bulkIcons ? <Download className="w-3.5 h-3.5" /> : undefined}>Download</Button>
              <Button size={!isDesktop ? 'touch' : bulkIcons ? 'sm' : 'xs'} variant="danger" onClick={() => setShowConfirm(true)}
                icon={bulkIcons ? <Trash2 className="w-3.5 h-3.5" /> : undefined}>Archive</Button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-0 mt-2">
        {searchResults !== null ? (
          <div className="flex flex-col">
            {resultTags.length > 0 && (
              <div className="flex flex-wrap gap-1 px-3 py-2 border-b border-line bg-surface-muted/50">
                <span className="text-xs text-fg-muted self-center mr-1">Filter by tag</span>
                {resultTags.map(tag => (
                  <button key={tag}
                          onClick={() => setTagFilter(prev =>
                            prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
                          )}
                          aria-pressed={tagFilter.includes(tag)}
                          className={`focus-ring text-xs font-medium h-6 px-2 rounded-control border transition-colors ${
                            tagFilter.includes(tag)
                              ? 'bg-accent border-accent text-white'
                              : 'bg-surface border-line text-fg-muted hover:text-fg hover:border-fg-subtle'
                          }`}>
                    {tagFilter.includes(tag) ? `${tag} ×` : tag}
                  </button>
                ))}
              </div>
            )}
            <div className="divide-y divide-gray-50/50 dark:divide-gray-800/50">
              {searchResults.length === 0 ? (
                <p className="text-sm text-fg-muted px-4 py-6">No sources match.</p>
              ) : (
                searchResults.map(entry => (
                  <div 
                    key={entry.filename}
                    className="group flex items-start px-3 hover:bg-surface-muted transition-colors"
                    onMouseEnter={() => setHoveredItem(entry.filename)}
                    onMouseLeave={() => setHoveredItem(null)}
                  >
                    <div className="w-6 shrink-0 flex justify-start items-start pt-3">
                      {(hoveredItem === entry.filename || selectedItems.size > 0 || isBulkMode) && (
                        <input
                          type="checkbox"
                          checked={selectedItems.has(entry.filename)}
                          onChange={() => toggleSelection(entry.filename)}
                          onClick={e => e.stopPropagation()}
                          aria-label={`Select ${entry.filename}`}
                          className="w-4 h-4 accent-blue-600 cursor-pointer"
                        />
                      )}
                    </div>
                    <button
                      onClick={() => { fetchSourceContent(entry.filename); setSearchQuery(''); setTagFilter([]); }}
                      className="focus-ring flex-1 text-left py-2.5 min-w-0 pr-1 rounded-control"
                    >
                      <div className="text-sm font-medium text-fg mb-1 truncate">{entry.filename}</div>
                      {entry.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {entry.tags.map(t => <Badge key={t} tone="accent">{t}</Badge>)}
                        </div>
                      )}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          sources.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-sm text-fg-muted mb-3">No sources yet. Add documents, callsheets or web pages to build the knowledge base from.</p>
              <Button variant="primary" size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => setShowAddModal(true)}>Add sources</Button>
            </div>
          ) : (
            <ul className="px-2 pt-1 space-y-px pb-4">
              {sources.map((source) => (
                <li 
                  key={source}
                  className="relative group flex items-center"
                  onMouseEnter={() => setHoveredItem(source)}
                  onMouseLeave={() => setHoveredItem(null)}
                >
                  {(hoveredItem === source || selectedItems.size > 0 || isBulkMode) && (
                    <input
                      type="checkbox"
                      checked={selectedItems.has(source)}
                      onChange={() => toggleSelection(source)}
                      onClick={e => e.stopPropagation()}
                      aria-label={`Select ${source}`}
                      className="absolute left-2 z-10 w-3.5 h-3.5 accent-blue-600 cursor-pointer"
                    />
                  )}
                    <button
                      onClick={() => fetchSourceContent(source)}
                      aria-current={selectedSource === source ? 'page' : undefined}
                      className={`focus-ring w-full min-h-8 text-left py-1.5 pl-7 pr-2 rounded-control text-sm transition-colors flex items-center ${
                        selectedSource === source
                          ? 'bg-accent-soft text-accent-fg font-medium'
                          : 'hover:bg-surface-muted text-fg'
                      }`}
                    >
                    <span className="flex items-start text-left min-w-0">
                      <FileCheck
                        className={`w-4 h-4 mr-2 mt-0.5 shrink-0 ${sourcesMetadata[source]?.ingested ? 'text-green-500' : 'text-fg-subtle opacity-60'}`}
                        aria-label={sourcesMetadata[source]?.ingested ? 'Ingested' : 'Not ingested yet'}
                      />
                      <span className="break-all line-clamp-2 leading-5">{source}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )
        )}
        
        </div>
      </div>

      {/* Drag Handle Gutter */}
      {isDesktop && (
        <div
          onMouseDown={handleMouseDown}
          className="w-1 bg-transparent hover:bg-blue-400 cursor-col-resize transition-colors z-20 flex-shrink-0"
        />
      )}

      {/* Main Content - Source View */}
      <div className={`flex-grow overflow-y-auto bg-white dark:bg-gray-900 flex-col ${!isDesktop && showMobileList ? 'hidden' : 'flex'} ${!isDesktop ? 'pb-24' : ''}`}>
        {/* Navigation Header */}
        <div className="hidden lg:flex border-b border-line px-6 h-14 shrink-0 items-center justify-between gap-4 sticky top-0 bg-surface/85 backdrop-blur-sm z-10">
          <div className="flex items-center gap-1 min-w-0">
            <IconButton label="Back" disabled={historyStack.length === 0} onClick={handleBack} icon={<ArrowLeft className="w-4 h-4" />} />
            <IconButton label="Forward" disabled={forwardStack.length === 0} onClick={handleForward} icon={<ArrowRight className="w-4 h-4" />} />
            {selectedSource && (
              <div className="flex items-center ml-2 gap-2 min-w-0">
                <span className="text-sm font-medium text-fg truncate" title={selectedSource}>{selectedSource}</span>
                {sourcesMetadata[selectedSource]?.ingested
                  ? <Badge tone="success"><Database className="w-3 h-3" aria-hidden="true" />Ingested</Badge>
                  : <Badge tone="warning">Not ingested</Badge>}
              </div>
            )}
          </div>

          {selectedSource && (
            <div className="flex items-center gap-1 shrink-0">
              {selectedItems.size === 0 && (
                <>
                  {!sourcesMetadata[selectedSource]?.ingested && (
                    <Button variant="primary" loading={ingesting === selectedSource} disabled={!!ingesting} onClick={handleIngest} icon={<Database className="w-4 h-4" />}>
                      {ingesting === selectedSource ? 'Ingesting…' : 'Ingest'}
                    </Button>
                  )}
                  <span className="flex items-center gap-0.5 ml-1 pl-1 border-l border-line">
                    <IconButton label="Download source" onClick={handleDownload} icon={<Download className="w-4 h-4" />} />
                    <IconButton label="Archive source" variant="danger" loading={isDeleting} onClick={handleDelete} icon={<Trash2 className="w-4 h-4" />} />
                  </span>
                </>
              )}
              {selectedItems.size > 0 && <Badge tone="warning">Bulk mode active</Badge>}
            </div>
          )}
        </div>

        {selectedSource && (
          <div className="flex flex-wrap items-center gap-1.5 px-5 sm:px-8 pt-5">
            {!isDesktop && (
              sourcesMetadata[selectedSource]?.ingested
                ? <Badge tone="success"><Database className="w-3 h-3" aria-hidden="true" />Ingested</Badge>
                : <Badge tone="warning">Not ingested</Badge>
            )}
            {sourceTags.map(tag => (
              <span key={tag}
                    className="inline-flex items-center gap-0.5 h-6 pl-2 pr-0.5 rounded-control bg-accent-soft text-accent-fg text-xs font-medium">
                {tag}
                <button onClick={() => handleRemoveSourceTag(tag)}
                        aria-label={`Remove tag ${tag}`}
                        className="focus-ring inline-flex items-center justify-center w-5 h-5 rounded-control hover:bg-accent/15">
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              </span>
            ))}
            {addingTag ? (
              <div className="relative">
                <input autoFocus value={newTagInput}
                       onChange={e => setNewTagInput(e.target.value)}
                       onKeyDown={e => {
                         if (e.key === 'Enter') handleAddSourceTag(newTagInput);
                         if (e.key === 'Escape') { setAddingTag(false); setNewTagInput(''); }
                       }}
                       placeholder="Tag name"
                       aria-label="New tag"
                       className="focus-ring h-6 w-32 text-xs bg-surface border border-line rounded-control px-2 text-fg placeholder:text-fg-subtle"
                       list="source-tag-vocab" />
                <datalist id="source-tag-vocab">
                  {tagVocabulary.filter(t => !sourceTags.includes(t)).map(t => <option key={t} value={t} />)}
                </datalist>
              </div>
            ) : (
              <button onClick={() => setAddingTag(true)}
                      className="focus-ring inline-flex items-center gap-1 h-6 px-2 rounded-control text-xs font-medium text-fg-muted hover:text-fg hover:bg-surface-muted border border-dashed border-line">
                <Plus className="w-3 h-3" aria-hidden="true" />
                Add tag
              </button>
            )}
          </div>
        )}

        <div className="px-5 py-6 sm:px-8 sm:py-6 flex-grow pb-28 lg:pb-8 min-w-0 overflow-x-hidden">
          {contentLoading ? (
            <div className="flex items-center justify-center h-full text-sm text-fg-muted" role="status">
              <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading source…
            </div>
          ) : content ? (
            selectedSource?.endsWith('.md') ? (
              <div className="prose prose-slate dark:prose-invert max-w-4xl mx-auto break-words text-gray-900 dark:text-gray-100">
                {(() => {
                   const { tags, content: cleanContent } = parseFrontmatter(content);
                   return (
                     <>
                       {tags.length > 0 && (
                         <dl className="not-prose grid grid-cols-[minmax(6rem,auto)_1fr] sm:grid-cols-[9rem_1fr] gap-x-4 gap-y-1.5 mb-8 px-4 py-3 rounded-surface border border-line bg-surface-muted/60 text-sm">
                           {tags.map((t, idx) => (
                             <React.Fragment key={idx}>
                               <dt className="text-fg-muted truncate py-0.5" title={t.key}>
                                 {(k => k.charAt(0).toUpperCase() + k.slice(1))(t.key.replace(/_/g, ' '))}
                               </dt>
                               <dd className="min-w-0 py-0.5 text-fg break-words">{t.value}</dd>
                             </React.Fragment>
                           ))}
                         </dl>
                       )}
                       <ReactMarkdown
                         remarkPlugins={[remarkGfm]}
                         components={{
                           a: ({ node, ...props }) => (
                             <a 
                               {...props} 
                               className="text-blue-600 dark:text-blue-400 hover:underline" 
                               target="_blank" 
                               rel="noopener noreferrer" 
                             />
                           )
                         }}
                       >
                         {cleanContent}
                       </ReactMarkdown>
                     </>
                   );
                })()}
              </div>
            ) : (
              <div className="max-w-4xl mx-auto bg-surface-muted p-5 rounded-surface border border-line">
                <pre className="whitespace-pre-wrap break-words font-mono text-[13px] text-fg leading-relaxed">
                  {content}
                </pre>
              </div>
            )
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-center px-6">
              <div className="w-12 h-12 rounded-surface bg-surface-muted flex items-center justify-center mb-4">
                <FileCheck className="w-6 h-6 text-fg-subtle" aria-hidden="true" />
              </div>
              <p className="text-sm font-medium text-fg">Select a source to view it</p>
              <p className="text-sm text-fg-muted mt-1">PDFs show their extracted text.</p>
            </div>
          )}
        </div>
      </div>

      {/* Floating Mobile Toggle Button */}
      {!isDesktop && !showMobileList && (
        <Fab
          label="Back to Sources List"
          className="fixed bottom-6 left-6"
          onClick={() => setShowMobileList(true)}
          icon={<ArrowLeft className="w-5 h-5" />}
        />
      )}

      {/* Floating Mobile Bulk Mode Button */}
      {!isDesktop && showMobileList && selectedItems.size === 0 && !isBulkMode && (
        <Fab
          label="Enter Bulk Mode"
          className="fixed bottom-6 right-6"
          onClick={() => setIsBulkMode(true)}
          icon={<ListChecks className="w-5 h-5" />}
        />
      )}

      {/* Floating Mobile Action Menu */}
      {!isDesktop && !showMobileList && selectedSource && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center">
          {showActionMenu && (
            selectedItems.size === 0 ? (
              <ActionMenu title={selectedSource}>
                {!sourcesMetadata[selectedSource]?.ingested && (
                  <ActionMenuItem tone="accent" icon={<Database className="w-4 h-4" />} loading={ingesting === selectedSource} disabled={!!ingesting}
                    onClick={() => { handleIngest(); setShowActionMenu(false); }}>
                    {ingesting === selectedSource ? 'Ingesting…' : 'Ingest'}
                  </ActionMenuItem>
                )}
                <ActionMenuItem icon={<Download className="w-4 h-4" />} onClick={() => { handleDownload(); setShowActionMenu(false); }}>Download</ActionMenuItem>
                <ActionMenuItem tone="danger" icon={<Trash2 className="w-4 h-4" />} loading={isDeleting} onClick={() => { handleDelete(); setShowActionMenu(false); }}>Archive</ActionMenuItem>
              </ActionMenu>
            ) : (
              <ActionMenu title={`${selectedItems.size} selected`}>
                <ActionMenuItem tone="accent" icon={<Database className="w-4 h-4" />} onClick={() => { handleBulkIngest(); setShowActionMenu(false); }}>Ingest selected</ActionMenuItem>
                <ActionMenuItem icon={<Download className="w-4 h-4" />} onClick={() => { handleBulkDownloadSources(); setShowActionMenu(false); }}>Download selected</ActionMenuItem>
                <ActionMenuItem tone="danger" icon={<Trash2 className="w-4 h-4" />} onClick={() => { setShowConfirm(true); setShowActionMenu(false); }}>Archive selected</ActionMenuItem>
              </ActionMenu>
            )
          )}
          
          <Fab
            label={showActionMenu ? 'Close actions' : 'Source actions'}
            aria-expanded={showActionMenu}
            onClick={() => setShowActionMenu(!showActionMenu)}
            icon={showActionMenu ? <X className="w-5 h-5" /> : <MoreVertical className="w-5 h-5" />}
          />
        </div>
      )}

      </div>{/* end inner flex row */}

      <AddSourcesModal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        onSourceAdded={(isAsync) => {
          if (isAsync) {
            startPolling(sources.length);
          } else {
            fetchSources();
            fetchSourceIndex();
          }
        }}
      />

      {error && (
        <ErrorToast message={error} onDismiss={() => setError(null)} />
      )}

      {showConfirm && (
        <ConfirmDialog
          title={`Archive ${selectedItems.size} source${selectedItems.size === 1 ? '' : 's'}?`}
          message="You can restore them from the Archive view."
          confirmLabel="Archive"
          onConfirm={handleBulkArchive}
          onCancel={() => setShowConfirm(false)}
        />
      )}
    </div>
  );
};

export default SourcesView;
