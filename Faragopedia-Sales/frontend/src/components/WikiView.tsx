import React, { useState, useEffect, useRef, useCallback } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import '../wiki-doc.css';
import MDEditor from '@uiw/react-md-editor';
import { FileText, ChevronRight, Loader2, ArrowLeft, ArrowRight, Edit3, Save, X, Trash2, Download, Plus, FilePlus, MoreVertical, MessageSquare, FolderPlus, Pencil, Search, ListChecks, MoveRight, List, Upload, Link2, Tags, Sparkles, Info, ExternalLink, SquarePen } from 'lucide-react';

import ChatPanel from './ChatPanel';
import InternalNotes, { splitInternalNotes } from './InternalNotes';
import ImportWikiModal from './ImportWikiModal';

import { API_BASE } from '../config';
import { Fab, Button, IconButton, Badge, Input, ActionMenu, ActionMenuItem, Dialog, Field } from './ui';
import { timeAgo, type PagesMetadata } from '../utils/pageMeta';
import { asOfDate } from '../utils/asOfDate';
import { typeIcon, sectionIcon, fieldLink } from '../utils/pageIcons';
import ErrorToast from './ErrorToast';
import ConfirmDialog from './ConfirmDialog';
import ArchiveDialog from './ArchiveDialog';
import MoveDialog from './MoveDialog';
import octopusMascot from '../assets/octopus-mascot.webp';

// Whole-page markdown editing is switched off for now: users were deleting
// frontmatter keys by accident. Field values stay editable inline. Flip this
// to true to bring the Edit button back.
const RAW_EDIT_ENABLED = false;

type PageTree = Record<string, string[]>;

type SearchEntry = {
  path: string;
  title: string;
  entity_type: string;
  tags: string[];
  frontmatter: Record<string, unknown>;
  content_preview: string;
};

type SearchIndex = {
  pages: SearchEntry[];
  sources: Array<{
    filename: string;
    display_name: string;
    tags: string[];
    metadata: { ingested: boolean; upload_date: string | null };
  }>;
};

// Simon's feedback #9 (Oct 2026). Draft wording, based on his own point in the
// discovery brief; replace with the text he approves.
const HOMEPAGE_DISCLAIMER =
  'Most of this information is extracted automatically from callsheets, emails and other ' +
  'documents, so some details may be incomplete, out of date or wrong. Check anything ' +
  'important before relying on it, and report mistakes so they can be fixed.';

/** Fixed-width slot that shows a blue dot for unread pages, so titles line up either way. */
const UnreadDot: React.FC<{ show: boolean }> = ({ show }) => (
  <span className="w-2 h-2 shrink-0 flex items-center justify-center" aria-hidden={!show}>
    {show && (
      <span
        role="img"
        aria-label="Unread"
        title="Unread"
        className="block w-2 h-2 rounded-full bg-blue-500 dark:bg-blue-400"
      />
    )}
  </span>
);

interface WikiViewProps {
  pagesMetadata: PagesMetadata;
  onMarkPageRead: (path: string) => void;
  /** Marks every unread page read (local state + POST /pages/mark-all-read). */
  onMarkAllRead: () => void;
  /** Page to open immediately, e.g. when navigating here from a chat link elsewhere. */
  initialPagePath?: string | null;
  /** Called once initialPagePath has been consumed, so the caller can clear it. */
  onInitialPageConsumed?: () => void;
  /** Bumped by the app's Home button: return to the wiki overview. */
  homeSignal?: number;
}

// Inline editors for page details. Defined at module level, not inside WikiView:
// a component declared inside another is a new type on every render, so React
// remounted these (losing the open editor and the draft) every time WikiView
// re-rendered, e.g. on the 5-second metadata poll or a hover in the page list.
const EnumFrontmatterValue: React.FC<{
  fieldKey: string;
  value: string;
  options: string[];
  indicator: React.ReactNode;
  isSaving: boolean;
  onSave: (field: string, value: string) => Promise<void>;
}> = ({ fieldKey, value, options, indicator, isSaving, onSave }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const select = (opt: string) => {
    setOpen(false);
    if (opt !== value) onSave(fieldKey, opt);
  };

  return (
    <span ref={ref} className="inline-flex items-center relative">
      <button
        disabled={isSaving}
        onClick={() => setOpen(o => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="focus-ring text-left text-fg cursor-pointer rounded-control px-1 -mx-1 hover:bg-surface-muted bg-transparent border-none"
      >
        {value || <span className="text-fg-subtle">—</span>}
      </button>
      {indicator}
      {open && (
        <span role="listbox" className="absolute left-0 top-full mt-1 z-50 min-w-[140px] p-1 rounded-surface shadow-lg border border-line bg-surface-raised flex flex-col">
          <button
            onClick={() => select('')}
            className="focus-ring text-left px-2 h-7 rounded-control text-sm text-fg-subtle hover:bg-surface-muted"
          >
            —
          </button>
          {options.map(opt => (
            <button
              key={opt}
              onClick={() => select(opt)}
              role="option"
              aria-selected={opt === value}
              className={`focus-ring text-left px-2 h-7 rounded-control text-sm hover:bg-surface-muted ${opt === value ? 'text-accent-fg font-medium' : 'text-fg'}`}
            >
              {opt}
            </button>
          ))}
        </span>
      )}
    </span>
  );
};

const TextFrontmatterValue: React.FC<{
  fieldKey: string;
  value: string;
  indicator: React.ReactNode;
  onSave: (field: string, value: string) => Promise<void>;
}> = ({ fieldKey, value, indicator, onSave }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (editing) inputRef.current?.focus(); }, [editing]);

  const commit = () => {
    setEditing(false);
    if (draft !== value) onSave(fieldKey, draft);
  };

  const href = !editing ? fieldLink(fieldKey, value) : null;
  if (href) {
    // A link opens on click; the pencil beside it edits the value.
    return (
      <span className="inline-flex items-center gap-1 min-w-0">
        <a href={href} target="_blank" rel="noopener noreferrer"
          className="text-blue-600 dark:text-blue-400 hover:underline truncate inline-flex items-center gap-1">
          <span className="truncate">{value}</span>
          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
        </a>
        <button
          type="button"
          className="focus-ring shrink-0 rounded-control p-0.5 text-fg-subtle hover:text-fg hover:bg-surface-muted"
          onClick={() => { setDraft(value); setEditing(true); }}
          aria-label={`Edit ${fieldKey}`}
          title="Edit"
        >
          <SquarePen className="w-3 h-3" aria-hidden="true" />
        </button>
        {indicator}
      </span>
    );
  }

  if (!editing) {
    return (
      <span className="inline-flex items-center">
        <button
          type="button"
          className="focus-ring text-left text-fg cursor-text rounded-control px-1 -mx-1 hover:bg-surface-muted"
          onClick={() => { setDraft(value); setEditing(true); }}
          title="Click to edit"
        >
          {value || <span className="text-fg-subtle">—</span>}
        </button>
        {indicator}
      </span>
    );
  }

  return (
    <input
      ref={inputRef}
      value={draft}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') { setDraft(value); setEditing(false); }
      }}
      aria-label={fieldKey}
      className="text-sm text-fg bg-surface border border-accent rounded-control px-1 -mx-1 outline-none ring-2 ring-accent/30 min-w-[6rem] w-full max-w-xs"
    />
  );
};


const WikiView: React.FC<WikiViewProps> = ({ pagesMetadata, onMarkPageRead, onMarkAllRead, initialPagePath, onInitialPageConsumed, homeSignal }) => {
  const [pageTree, setPageTree] = useState<PageTree>({});
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [entityTypes, setEntityTypes] = useState<Record<string, { name: string; description?: string; singular?: string }>>({});
  const [selectedPage, setSelectedPage] = useState<string | null>(null);
  // The page on screen now, for async callbacks that finish after the reader moves on.
  const selectedPageRef = useRef<string | null>(null);
  selectedPageRef.current = selectedPage;
  const [content, setContent] = useState<string | null>(null);
  const [backlinks, setBacklinks] = useState<string[]>([]);
  const [historyStack, setHistoryStack] = useState<string[]>([]);
  const [forwardStack, setForwardStack] = useState<string[]>([]);
  
  // Editing states
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [editedContent, setEditedContent] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isSystemPage, setIsSystemPage] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [showNewPageMenu, setShowNewPageMenu] = useState(false);

  // Resizable sidebar state
  const [sidebarWidth, setSidebarWidth] = useState<number>(256);
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  // Track pagesMetadata keys to detect newly ingested pages
  const seenPageKeysRef = useRef<Set<string>>(new Set());

  // Mobile/Tablet responsive states
  const [isDesktop, setIsDesktop] = useState(window.innerWidth >= 1024);
  const [showMobileList, setShowMobileList] = useState(true);
  const [showActionMenu, setShowActionMenu] = useState(false);
  const [showChat, setShowChat] = useState<boolean>(false);
  const [chatWidth, setChatWidth] = useState<number>(350);
  const dragChatRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [contentLoading, setContentLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Search state
  const [searchQuery, setSearchQuery] = useState<string>('');
  // "Unread" filter: a flat list of unread pages instead of the tree. Pages opened while
  // it is on stay listed (snapshot) so the list doesn't jump under the pointer.
  const [showUnreadOnly, setShowUnreadOnly] = useState(false);
  const [unreadSnapshot, setUnreadSnapshot] = useState<Set<string>>(new Set());
  const [showMarkAllConfirm, setShowMarkAllConfirm] = useState(false);
  const [searchIndex, setSearchIndex] = useState<SearchIndex | null>(null);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [suggestedTags, setSuggestedTags] = useState<string[]>([]);

  // Tag management state
  const [pageTags, setPageTags] = useState<string[]>([]);
  const [tagVocabulary, setTagVocabulary] = useState<string[]>([]);
  const [addingTag, setAddingTag] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');
  const [isBulkMode, setIsBulkMode] = useState(false);

  // Folder management state
  const [showNewFolderDialog, setShowNewFolderDialog] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderDisplayName, setNewFolderDisplayName] = useState('');
  const [newFolderDescription, setNewFolderDescription] = useState('');
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [renameFolderValue, setRenameFolderValue] = useState('');
  const [renamingPage, setRenamingPage] = useState<string | null>(null);
  const [renamePageValue, setRenamePageValue] = useState('');
  const [showMobileRenameInput, setShowMobileRenameInput] = useState(false);
  const [showMoveDialog, setShowMoveDialog] = useState(false);
  const [selectedPages, setSelectedPages] = useState<Set<string>>(new Set());
  const [hoveredPage, setHoveredPage] = useState<string | null>(null);
  // Pages waiting in the archive dialog; 'single' is the open page, 'bulk' the selection.
  const [archiveTarget, setArchiveTarget] = useState<{ paths: string[]; mode: 'single' | 'bulk' } | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [showBulkMoveDialog, setShowBulkMoveDialog] = useState(false);

  // Frontmatter inline editing
  const [fieldSchema, setFieldSchema] = useState<Record<string, string[]>>({});
  const [savingField, setSavingField] = useState<string | null>(null);
  const [savedField, setSavedField] = useState<string | null>(null);

  const fetchSearchIndex = async () => {
    try {
      const res = await fetch(`${API_BASE}/search/index`);
      if (!res.ok) return;
      const data: SearchIndex = await res.json();
      setSearchIndex(data);
    } catch {
      // search unavailable — silently degrade
    }
  };

  const fetchFieldSchema = async (pagePath: string) => {
    const entityType = pagePath.split('/')[0];
    if (!entityType || entityType.startsWith('_')) {
      setFieldSchema({});
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/entity-types/${entityType}/field-schema`);
      if (!res.ok) { setFieldSchema({}); return; }
      const data = await res.json();
      setFieldSchema(data.schema ?? {});
    } catch {
      setFieldSchema({});
    }
  };

  const fetchTagVocabulary = async () => {
    try {
      const res = await fetch(`${API_BASE}/tags`);
      if (!res.ok) return;
      const data: Record<string, number> = await res.json();
      setTagVocabulary(Object.keys(data).sort());
    } catch {}
  };

  const fetchEntityTypes = async () => {
    try {
      const response = await fetch(`${API_BASE}/entity-types`);
      if (!response.ok) throw new Error('Failed to fetch entity types');
      const data = await response.json();
      setEntityTypes(data);
      setExpandedSections(prev => {
        const next = { ...prev };
        for (const key of Object.keys(data)) {
          if (!(key in next)) next[key] = false;
        }
        return next;
      });
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    fetchEntityTypes();
    fetchPages();
    fetchSearchIndex();
    fetchTagVocabulary();

    // Track window resizes for responsive layout
    const handleResize = () => setIsDesktop(window.innerWidth >= 1024);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const currentKeys = Object.keys(pagesMetadata);
    if (seenPageKeysRef.current.size === 0) {
      // First time we see pages — record them, don't trigger a redundant fetch
      seenPageKeysRef.current = new Set(currentKeys);
      return;
    }
    const hasNew = currentKeys.some(k => !seenPageKeysRef.current.has(k));
    if (hasNew) {
      seenPageKeysRef.current = new Set(currentKeys);
      fetchPages();
    }
  }, [pagesMetadata]);

  const togglePageSelection = (path: string) => {
    setSelectedPages(prev => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path); else next.add(path);
      return next;
    });
  };

  const selectAllPages = () => {
    // Select based on current search results if searching, otherwise all pages
    if (searchResults) {
      setSelectedPages(new Set(searchResults.map(r => r.path)));
    } else {
      const allPaths: string[] = Object.values(pageTree).flat();
      setSelectedPages(new Set(allPaths));
    }
  };

  const clearPageSelection = () => { setSelectedPages(new Set()); setIsBulkMode(false); };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') clearPageSelection();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleMouseDown = (e: React.MouseEvent) => {
    dragRef.current = { startX: e.clientX, startWidth: sidebarWidth };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const handleChatMouseDown = (e: React.MouseEvent) => {
    dragChatRef.current = { startX: e.clientX, startWidth: chatWidth };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (dragRef.current) {
      const { startX, startWidth } = dragRef.current;
      const newWidth = Math.min(Math.max(200, startWidth + (e.clientX - startX)), 800);
      setSidebarWidth(newWidth);
    }
    if (dragChatRef.current) {
      const { startX, startWidth } = dragChatRef.current;
      const newWidth = Math.min(Math.max(250, startWidth - (e.clientX - startX)), 800);
      setChatWidth(newWidth);
    }
  }, []);

  const handleMouseUp = useCallback(() => {
    if (dragRef.current) dragRef.current = null;
    if (dragChatRef.current) dragChatRef.current = null;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }, []);

  useEffect(() => {
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [handleMouseMove, handleMouseUp]);

  const fetchPages = async () => {
    try {
      setLoading(true);
      const response = await fetch(`${API_BASE}/pages`);
      if (!response.ok) throw new Error('Failed to fetch pages');
      const data: PageTree = await response.json();
      setPageTree(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const toggleSection = (section: string) => {
    setExpandedSections(prev => ({ ...prev, [section]: !prev[section] }));
  };

  const fetchPageContent = async (filename: string, addToHistory: boolean = true, skipDirtyCheck: boolean = false) => {
    if (!skipDirtyCheck && isEditing && editedContent !== content) {
      if (!window.confirm('You have unsaved changes. Discard them and navigate away?')) return;
    }

    try {
      setContentLoading(true);
      setIsEditing(false);
      setIsSystemPage(false);

      // History management
      if (addToHistory && selectedPage && selectedPage !== filename) {
        setHistoryStack(prev => [...prev, selectedPage]);
        setForwardStack([]);
      }

      setSelectedPage(filename);
      onMarkPageRead(filename);
      fetchFieldSchema(filename);

      // Fetch content and backlinks in parallel
      const [contentRes, backlinksRes] = await Promise.all([
        fetch(`${API_BASE}/pages/${encodeURIComponent(filename)}`),
        fetch(`${API_BASE}/pages/${encodeURIComponent(filename)}/backlinks`)
      ]);

      if (!contentRes.ok) throw new Error('Failed to fetch page content');
      
      const contentData = await contentRes.json();
      const backlinksData = backlinksRes.ok ? await backlinksRes.json() : [];

      setContent(contentData.content);
      setEditedContent(contentData.content);
      setBacklinks(backlinksData);

      // Parse tags from frontmatter
      const tagsMatch = contentData.content.match(/^tags:\s*\n((?:\s*-\s+\S+\n?)*)/m);
      if (tagsMatch) {
        const tags = tagsMatch[1]
          .split('\n')
          .map((l: string) => l.replace(/^\s*-\s+/, '').trim())
          .filter(Boolean);
        setPageTags(tags);
      } else {
        const inlineMatch = contentData.content.match(/^tags:\s*\[([^\]]*)\]/m);
        if (inlineMatch) {
          setPageTags(inlineMatch[1].split(',').map((t: string) => t.trim().replace(/['"]/g, '')).filter(Boolean));
        } else {
          setPageTags([]);
        }
      }
      setSuggestedTags([]);

      const systemMatch = /^system:\s*true\s*$/m.test(contentData.content);
      setIsSystemPage(systemMatch);

      // Auto-switch away from list view on small screens
      setShowMobileList(false);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setContentLoading(false);
    }
  };

  // Home: back to the overview (welcome page). The page being left goes on the
  // history stack, so Back returns to it.
  const goHome = () => {
    if (isEditing && editedContent !== content) {
      if (!window.confirm('You have unsaved changes. Discard them and go to the homepage?')) return;
    }
    if (selectedPage) {
      setHistoryStack(prev => [...prev, selectedPage]);
      setForwardStack([]);
    }
    setIsEditing(false);
    setIsSystemPage(false);
    setSelectedPage(null);
    setContent(null);
    setShowMobileList(false);
  };

  useEffect(() => {
    if (homeSignal) goHome();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeSignal]);

  useEffect(() => {
    if (!initialPagePath) return;
    fetchPageContent(initialPagePath, true, true);
    onInitialPageConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPagePath]);

  const handleSave = async () => {
    if (!selectedPage) return;
    try {
      setIsSaving(true);
      const response = await fetch(`${API_BASE}/pages/${encodeURIComponent(selectedPage)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: editedContent }),
      });

      if (!response.ok) throw new Error('Failed to save page');

      const saveData = await response.json();
      if (saveData.suggested_tags && saveData.suggested_tags.length > 0) {
        setSuggestedTags(saveData.suggested_tags);
      }

      setContent(editedContent);
      setIsEditing(false);

      if (saveData.new_filename) {
        // File was renamed from Untitled — navigate to the new path
        await fetchPages();
        setSelectedPage(saveData.new_filename);
        await fetchPageContent(saveData.new_filename, true, true);
      } else {
        fetchPages();
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleNewPage = async (entityType: string) => {
    try {
      setIsCreating(true);
      setShowNewPageMenu(false);
      const response = await fetch(`${API_BASE}/pages?entity_type=${entityType}`, { method: 'POST' });
      if (!response.ok) throw new Error('Failed to create new page');
      const data = await response.json();
      await fetchPages();
      await fetchPageContent(data.filename);
      if (RAW_EDIT_ENABLED) setIsEditing(true); // Open in edit mode immediately
      setShowMobileList(false); // Move focus to content view on mobile
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsCreating(false);
    }
  };

  const handleAddTag = async (tag: string) => {
    const trimmed = tag.toLowerCase().trim();
    if (!trimmed || pageTags.includes(trimmed) || !selectedPage) return;
    const newTags = [...pageTags, trimmed];
    setPageTags(newTags);
    setAddingTag(false);
    setNewTagInput('');
    try {
      await fetch(`${API_BASE}/pages/${encodeURIComponent(selectedPage)}/tags`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tags: newTags }),
      });
      fetchSearchIndex();
      fetchTagVocabulary();
    } catch { setPageTags(pageTags); }
  };

  const handleRemoveTag = async (tag: string) => {
    if (!selectedPage) return;
    const newTags = pageTags.filter(t => t !== tag);
    setPageTags(newTags);
    try {
      await fetch(`${API_BASE}/pages/${encodeURIComponent(selectedPage)}/tags`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tags: newTags }),
      });
      fetchSearchIndex();
    } catch { setPageTags(pageTags); }
  };

  const handleAcceptSuggestedTag = async (tag: string) => {
    setSuggestedTags(prev => prev.filter(t => t !== tag));
    await handleAddTag(tag);
  };

  const handleDelete = () => {
    if (!selectedPage) return;
    setArchiveTarget({ paths: [selectedPage], mode: 'single' });
  };

  const archivePages = async (unlink: boolean) => {
    if (!archiveTarget) return;
    if (archiveTarget.mode === 'bulk') return handleBulkArchivePages(unlink);
    const path = archiveTarget.paths[0];
    try {
      setArchiving(true);
      setIsDeleting(true);
      const response = await fetch(`${API_BASE}/pages/${encodeURIComponent(path)}?unlink=${unlink}`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error('Failed to archive the page');

      setArchiveTarget(null);
      if (selectedPage === path) {
        setSelectedPage(null);
        setContent(null);
        setIsSystemPage(false);
      }
      fetchPages();
    } catch (err: any) {
      setArchiveTarget(null);
      setError(err.message);
    } finally {
      setArchiving(false);
      setIsDeleting(false);
    }
  };

  const handleBulkArchivePages = async (unlink: boolean) => {
    setArchiving(true);
    try {
      const res = await fetch(`${API_BASE}/pages/bulk`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: Array.from(selectedPages), unlink }),
      });
      const data = await res.json();
      if (data.errors?.length) {
        setError(`Failed to archive: ${data.errors.join(', ')}`);
      }
      // If currently selected page was archived, clear it
      if (selectedPage && selectedPages.has(selectedPage)) {
        setSelectedPage(null);
        setContent(null);
        setIsSystemPage(false);
      }
      clearPageSelection();
      fetchPages();
    } catch {
      setError('Failed to archive selected pages');
    } finally {
      setArchiving(false);
      setArchiveTarget(null);
    }
  };

  const handleBulkMove = async (destination: string) => {
    setShowBulkMoveDialog(false);
    try {
      const res = await fetch(`${API_BASE}/pages/bulk-move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: Array.from(selectedPages), destination }),
      });
      const data = await res.json();
      const movedCount = data.moved?.length ?? 0;
      const linkCount = Object.values(data.links_rewritten ?? {}).reduce((a: number, b) => a + (b as number), 0);
      if (data.errors?.length) {
        setError(`Moved ${movedCount} page(s). Failed: ${data.errors.map((e: { path: string }) => e.path).join(', ')}`);
      } else if (movedCount > 0) {
        const linkMsg = linkCount > 0 ? ` ${linkCount} link(s) updated.` : '';
        setError(`Moved ${movedCount} page(s) to ${destination}.${linkMsg}`);
      }
      clearPageSelection();
      fetchPages();
    } catch {
      setError('Failed to move selected pages');
    }
  };

  const handleBulkDownloadPages = async () => {
    try {
      const res = await fetch(`${API_BASE}/pages/bulk-download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: Array.from(selectedPages) }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.detail ?? 'Failed to download pages');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pages-export.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      setError('Failed to download selected pages');
    }
  };

  const handleDownload = () => {
    if (!selectedPage) return;
    window.open(`${API_BASE}/pages/${encodeURIComponent(selectedPage)}/download`);
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim() || !newFolderDisplayName.trim()) return;
    try {
      const response = await fetch(`${API_BASE}/folders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newFolderName.trim().toLowerCase().replace(/\s+/g, '-'),
          display_name: newFolderDisplayName.trim(),
          description: newFolderDescription.trim(),
        }),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || 'Failed to create folder');
      }
      setShowNewFolderDialog(false);
      setNewFolderName('');
      setNewFolderDisplayName('');
      setNewFolderDescription('');
      await fetchEntityTypes();
      await fetchPages();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeleteFolder = async (folderName: string) => {
    if (!window.confirm(`Delete the "${folderName}" folder? It must be empty.`)) return;
    try {
      const response = await fetch(`${API_BASE}/folders/${folderName}`, { method: 'DELETE' });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || 'Failed to delete folder');
      }
      setSelectedFolder(null);
      await fetchEntityTypes();
      await fetchPages();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleRenameFolder = async (oldName: string) => {
    if (!renameFolderValue.trim()) return;
    const newName = renameFolderValue.trim().toLowerCase().replace(/\s+/g, '-');
    try {
      const response = await fetch(`${API_BASE}/folders/${oldName}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_name: newName }),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || 'Failed to rename folder');
      }
      setRenamingFolder(null);
      setRenameFolderValue('');
      // Update selectedFolder if the renamed folder was selected
      if (selectedFolder === oldName) {
        setSelectedFolder(newName);
      } else {
        // Clear selectedFolder for safety since the folder structure changed
        setSelectedFolder(null);
      }
      // Update selectedPage path if it was in the renamed folder
      if (selectedPage?.startsWith(oldName + '/')) {
        setSelectedPage(selectedPage.replace(oldName + '/', newName + '/'));
      }
      await fetchEntityTypes();
      await fetchPages();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleRenamePage = async (pagePath: string) => {
    const newName = renamePageValue.trim();
    if (!newName) { setRenamingPage(null); setShowMobileRenameInput(false); return; }
    try {
      const response = await fetch(`${API_BASE}/pages/${encodeURIComponent(pagePath)}/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_name: newName }),
      });
      if (!response.ok) throw new Error('Failed to rename page');
      const data = await response.json();
      setRenamingPage(null);
      setRenamePageValue('');
      setShowMobileRenameInput(false);
      setShowActionMenu(false);
      await fetchPages();
      if (selectedPage === pagePath) {
        setSelectedPage(data.new_path);
        await fetchPageContent(data.new_path);
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleMovePage = async (targetFolder: string) => {
    if (!selectedPage) return;
    try {
      const response = await fetch(`${API_BASE}/pages/${encodeURIComponent(selectedPage)}/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_folder: targetFolder }),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || 'Failed to move page');
      }
      const data = await response.json();
      setSelectedPage(data.new_path);
      setShowMoveDialog(false);
      await fetchPages();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleBack = () => {
    if (historyStack.length === 0) return;
    const previous = historyStack[historyStack.length - 1];
    setHistoryStack(prev => prev.slice(0, -1));
    if (selectedPage) setForwardStack(prev => [selectedPage, ...prev]);
    fetchPageContent(previous, false);
  };

  const handleForward = () => {
    if (forwardStack.length === 0) return;
    const next = forwardStack[0];
    setForwardStack(prev => prev.slice(1));
    if (selectedPage) setHistoryStack(prev => [...prev, selectedPage]);
    fetchPageContent(next, false);
  };

  const processWikiLinks = (text: string, tree: PageTree) => {
    return text.replace(/\[\[(.*?)\]\]/g, (_match, p1) => {
      const trimmed = p1.trim();

      // If it already contains a slash, it's a full path reference
      if (trimmed.includes('/')) {
        return `[${trimmed.split('/').pop()?.replace(/-/g, ' ')}](#${trimmed.replace('/', '__')})`;
      }

      // Otherwise, look up which subdirectory contains this page
      const slug = trimmed.toLowerCase().replace(/\s+/g, '-');
      for (const [_section, pages] of Object.entries(tree)) {
        const found = pages.find(p => p.endsWith(`/${slug}.md`));
        if (found) {
          const ref = found.replace('/', '__').replace('.md', '');
          return `[${trimmed}](#${ref})`;
        }
      }

      // Fallback: render as plain anchor
      return `[${trimmed}](#${slug})`;
    });
  };

  const resolvePageLink = (name: string): string | null => {
    const slug = name.toLowerCase().replace(/\s+/g, '-');
    for (const [, pages] of Object.entries(pageTree)) {
      const found = pages.find(p => p.endsWith(`/${slug}.md`));
      if (found) return found;
    }
    return null;
  };

  const renderWikiToken = (text: string, key: string | number): React.ReactNode => {
    const wikiMatch = text.match(/^\[\[(.*?)\]\]$/);
    const name = wikiMatch ? wikiMatch[1].trim() : text.trim();
    let pagePath: string;
    let displayText: string;
    if (name.includes('/')) {
      displayText = name.split('/').pop()?.replace(/-/g, ' ') || name;
      pagePath = name + '.md';
    } else {
      displayText = name;
      pagePath = resolvePageLink(name) ?? (name.toLowerCase().replace(/\s+/g, '-') + '.md');
    }
    const path = pagePath;
    const isLinked = wikiMatch || resolvePageLink(name) !== null;
    if (isLinked) {
      return (
        <button key={key} onClick={() => fetchPageContent(path)}
          className="focus-ring rounded-sm text-blue-600 dark:text-blue-400 hover:underline cursor-pointer font-medium">
          {displayText}
        </button>
      );
    }
    return <span key={key}>{displayText}</span>;
  };

  const patchFrontmatterField = async (field: string, value: string) => {
    if (!selectedPage) return;
    setSavingField(field);
    try {
      await fetch(`${API_BASE}/pages/${encodeURIComponent(selectedPage)}/frontmatter`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ field, value }),
      });
      setContent(prev => {
        if (!prev) return prev;
        // A cleared field is saved as '' (as the server writes it), so its row
        // stays on the page with the "—" placeholder instead of disappearing.
        return prev.replace(
          new RegExp(`^(${field}\\s*:).*$`, 'm'),
          `$1 ${value === '' ? "''" : value}`
        );
      });
      setSavedField(field);
      setTimeout(() => setSavedField(null), 1500);
    } catch {
      // silently fail — raw editor still available
    } finally {
      setSavingField(null);
    }
  };

  // Decode a raw YAML scalar string: strip outer quotes and unescape
  // single-quote sequences ('') so [[L''Oreal]] → [[L'Oreal]].
  const decodeYamlScalar = (raw: string): string => {
    const trimmed = raw.trim();
    if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
      return trimmed.slice(1, -1).replace(/''/g, "'");
    }
    if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
      return trimmed.slice(1, -1);
    }
    return trimmed;
  };

  const renderFrontmatterValue = (raw: string): React.ReactNode => {
    const value = decodeYamlScalar(raw);

    // Handle inline array values: ["a", "b"] or [] — but not [[wikilinks]]
    if (value.startsWith('[') && !value.startsWith('[[') && value.endsWith(']')) {
      const inner = value.slice(1, -1).trim();
      if (!inner) return <span className="text-gray-400 dark:text-gray-500 italic text-xs">none</span>;
      const items = (inner.match(/"[^"]*?"|'[^']*?'|\[\[.*?\]\]|[^,]+/g) ?? [])
        .map(s => s.replace(/^["'\s]+|["'\s]+$/g, '').trim())
        .filter(Boolean);
      return (
        <span className="flex flex-wrap gap-1">
          {items.map((item, i) => (
            <span key={i} className="inline-flex items-center px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-900/30 border border-blue-100 dark:border-blue-800 text-xs">
              {renderWikiToken(item, i)}
            </span>
          ))}
        </span>
      );
    }

    // Handle scalar values with optional [[wikilinks]] inline
    const parts: React.ReactNode[] = [];
    const regex = /\[\[(.*?)\]\]/g;
    let lastIndex = 0;
    let match;
    while ((match = regex.exec(value)) !== null) {
      if (match.index > lastIndex) parts.push(value.slice(lastIndex, match.index));
      parts.push(renderWikiToken(match[0], match.index));
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < value.length) parts.push(value.slice(lastIndex));
    return parts.length ? <>{parts}</> : value;
  };

  const READ_ONLY_FM_FIELDS = new Set(['type', 'name']);

  // A render function, not a component, for the same reason as the editors above.
  const frontmatterValue = (fieldKey: string, raw: string): React.ReactNode => {
    const value = decodeYamlScalar(raw);
    const isSaving = savingField === fieldKey;
    const isSaved = savedField === fieldKey;
    const isReadOnly = READ_ONLY_FM_FIELDS.has(fieldKey);

    if (value.startsWith('[') && !value.startsWith('[[')) {
      return <span className="text-fg">{renderFrontmatterValue(raw)}</span>;
    }

    if (isReadOnly) {
      // `type` holds the folder's singular ("client"); show it as a label ("Client").
      if (fieldKey === 'type' && value) return <span className="text-fg">{value.charAt(0).toUpperCase() + value.slice(1)}</span>;
      return <span className="text-fg">{renderFrontmatterValue(raw)}</span>;
    }

    const indicator = isSaving
      ? <Loader2 className="ml-1.5 w-3 h-3 animate-spin text-fg-subtle" aria-label="Saving" />
      : isSaved
      ? <span className="ml-1.5 text-xs text-green-600 dark:text-green-400" aria-label="Saved">✓</span>
      : null;

    if (fieldSchema[fieldKey]) {
      return <EnumFrontmatterValue fieldKey={fieldKey} value={value} options={fieldSchema[fieldKey]} indicator={indicator} onSave={patchFrontmatterField} isSaving={isSaving} />;
    }

    return <TextFrontmatterValue fieldKey={fieldKey} value={value} indicator={indicator} onSave={patchFrontmatterField} />;
  };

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

  const searchResults: SearchEntry[] | null = (() => {
    if (!searchIndex || !searchQuery.trim()) return null;
    const q = searchQuery.toLowerCase();
    return searchIndex.pages.filter(page => {
      const matchesQuery =
        page.title.toLowerCase().includes(q) ||
        page.content_preview.toLowerCase().includes(q) ||
        page.tags.some(t => t.toLowerCase().includes(q)) ||
        Object.values(page.frontmatter).some(v => String(v).toLowerCase().includes(q));
      const matchesTags =
        tagFilter.length === 0 || tagFilter.every(t => page.tags.includes(t));
      return matchesQuery && matchesTags;
    });
  })();

  const resultTags: string[] = (() => {
    if (!searchResults) return [];
    const all = new Set<string>();
    searchResults.forEach(r => r.tags.forEach(t => all.add(t)));
    return Array.from(all).sort();
  })();

  const totalPageCount = Object.values(pageTree).reduce((sum, pages) => sum + pages.length, 0);
  const entityTypeCount = Object.keys(entityTypes).length;

  const sectionStats: Array<{ section: string; name: string; total: number; unread: number }> =
    Object.entries(entityTypes).map(([section, typeData]) => {
      const sectionPages = pageTree[section] || [];
      const unread = sectionPages.filter(p => pagesMetadata[p]?.read === false).length;
      return { section, name: typeData.name || section, total: sectionPages.length, unread };
    }).sort((a, b) => b.total - a.total);

  const totalUnreadCount = sectionStats.reduce((sum, s) => sum + s.unread, 0);

  const isUnread = (path: string) => pagesMetadata[path]?.read === false;
  const bulkIcons = !isDesktop || sidebarWidth >= 340;

  // Display names: the page's real title from the search index ("Harbour & Pine"),
  // falling back to the filename ("harbour and pine") before the index loads.
  const titleByPath: Record<string, string> = {};
  searchIndex?.pages.forEach(pg => { if (pg.title) titleByPath[pg.path] = pg.title; });
  const pageLabel = (path: string) =>
    titleByPath[path] || (path.split('/').pop() || path).replace(/\.md$/, '').replace(/[-_]/g, ' ');

  // Rows for the Unread list: pages that are unread now, plus any opened since the filter
  // was turned on. Only pages still in the tree (deleted pages can linger in metadata).
  const unreadList: Array<{ path: string; section: string; sectionName: string }> = showUnreadOnly
    ? Object.entries(pageTree)
        .flatMap(([section, pages]) =>
          pages
            .filter(p => isUnread(p) || unreadSnapshot.has(p))
            .map(p => ({ path: p, section, sectionName: entityTypes[section]?.name || section })))
        .sort((a, b) => {
          const ta = pagesMetadata[a.path]?.changed_at || '';
          const tb = pagesMetadata[b.path]?.changed_at || '';
          if (ta !== tb) return ta < tb ? 1 : -1;
          return a.path.localeCompare(b.path);
        })
    : [];

  // Homepage "Recently updated": pages with a known change time that still exist.
  const sectionOf: Record<string, string> = {};
  Object.entries(pageTree).forEach(([section, pages]) => pages.forEach(p => { sectionOf[p] = section; }));
  const recentPages = Object.entries(pagesMetadata)
    .filter(([path, m]) => m.changed_at && sectionOf[path])
    .sort((a, b) => (a[1].changed_at! < b[1].changed_at! ? 1 : -1))
    .slice(0, 6)
    .map(([path]) => ({ path, section: sectionOf[path] }));

  const openUnreadFilter = () => {
    const now = new Set(Object.values(pageTree).flat().filter(isUnread));
    setUnreadSnapshot(now);
    setShowUnreadOnly(true);
    setSearchQuery('');
    setTagFilter([]);
    if (!isDesktop) setShowMobileList(true);
  };

  // Homepage section table: open that section in the page list. Always expands (never
  // collapses), and on mobile switches to the list, which is otherwise hidden behind the homepage.
  const openSection = (section: string) => {
    setShowUnreadOnly(false);
    setUnreadSnapshot(new Set());
    setSearchQuery('');
    setTagFilter([]);
    setExpandedSections(prev => ({ ...prev, [section]: true }));
    setSelectedFolder(section);
    if (!isDesktop) setShowMobileList(true);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.getElementById(`wiki-section-${section}`)?.scrollIntoView({ block: 'start' });
    }));
  };

  const closeUnreadFilter = () => {
    setShowUnreadOnly(false);
    setUnreadSnapshot(new Set());
  };

  const handleMarkAllRead = () => {
    setShowMarkAllConfirm(false);
    onMarkAllRead();
  };

  const highlightMatch = (text: string, query: string): React.ReactNode => {
    if (!query.trim()) return text;
    const idx = text.toLowerCase().indexOf(query.toLowerCase());
    if (idx === -1) return text;
    return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-yellow-100 text-yellow-900 dark:bg-yellow-400/25 dark:text-yellow-100 rounded-sm px-0.5">{text.slice(idx, idx + query.length)}</mark>
      {text.slice(idx + query.length)}
    </>
  );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="animate-spin mr-2" /> Loading the knowledge base…
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full relative">
      {/* Search bar — full width above sidebar+content */}
      <div className="border-b border-line bg-surface px-4 h-11 flex items-center gap-3">
        <Search className="w-4 h-4 text-fg-subtle shrink-0" aria-hidden="true" />
        <input
          type="search"
          value={searchQuery}
          onChange={e => { setSearchQuery(e.target.value); setTagFilter([]); }}
          placeholder="Search the knowledge base…"
          aria-label="Search the knowledge base"
          className="flex-1 bg-transparent text-sm text-fg placeholder:text-fg-subtle outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {searchIndex && searchResults && (
          <span className="text-xs text-fg-muted shrink-0 tabular-nums" aria-live="polite">
            {`${searchResults.length} result${searchResults.length !== 1 ? 's' : ''}`}
          </span>
        )}
        {searchQuery && (
          <IconButton
            label="Clear search"
            size="sm"
            tooltip={false}
            onClick={() => { setSearchQuery(''); setTagFilter([]); }}
            icon={<X className="w-4 h-4" />}
          />
        )}
        {!searchIndex && <span className="text-xs text-fg-muted">Search unavailable</span>}
      </div>
      <div className="flex flex-1 min-h-0 relative">
      {/* Sidebar - Page List */}
      <div 
        className={`border-r dark:border-gray-800 bg-white dark:bg-gray-900 flex flex-col flex-shrink-0 ${!isDesktop && !showMobileList ? 'hidden' : 'flex'} ${!isDesktop ? 'w-full' : ''}`}
        style={isDesktop ? { width: sidebarWidth } : undefined}
      >
        <div className="px-4 h-14 border-b border-line flex-shrink-0 flex items-center justify-between">
          <h2 className="text-base font-semibold text-fg">Pages</h2>
          <div className="flex items-center gap-0.5">
            {!isDesktop && (
              <IconButton
                label="Knowledge base overview"
                onClick={() => { setSelectedPage(null); setContent(null); setShowMobileList(false); }}
                icon={<FileText className="w-4 h-4" />}
              />
            )}
            <IconButton
              label="New folder"
              onClick={() => setShowNewFolderDialog(true)}
              icon={<FolderPlus className="w-4 h-4" />}
            />
            <IconButton
              label={selectedFolder ? `Import markdown into ${entityTypes[selectedFolder]?.name || selectedFolder}` : 'Import markdown (select a folder first)'}
              disabled={!selectedFolder}
              onClick={() => setShowImportModal(true)}
              icon={<Upload className="w-4 h-4" />}
            />
            <div className="relative">
              <IconButton
                label="New page"
                variant="accent"
                loading={isCreating}
                aria-haspopup="menu"
                aria-expanded={showNewPageMenu}
                onClick={() => setShowNewPageMenu(prev => !prev)}
                icon={<FilePlus className="w-4 h-4" />}
              />
              {showNewPageMenu && (
                <div role="menu" className="absolute right-0 mt-1 w-48 p-1 bg-surface-raised rounded-surface shadow-lg border border-line z-20">
                  <p className="px-2 pt-1 pb-1.5 text-xs font-medium text-fg-muted">New page in…</p>
                  {Object.entries(entityTypes).map(([type, data]) => (
                    <button
                      key={type}
                      role="menuitem"
                      onClick={() => handleNewPage(type)}
                      className="focus-ring w-full text-left px-2 h-8 rounded-control text-sm text-fg hover:bg-surface-muted transition-colors"
                    >
                      {data.name || type}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Bulk Action Toolbar - Now Sticky at Top */}
        {(selectedPages.size > 0 || isBulkMode) && (
          <div className="bg-surface-raised border border-line rounded-surface p-2 mt-2 mx-3 shadow-sm">
            <div className="flex items-center justify-between mb-2 pl-1">
              <span className="text-ui font-medium text-fg tabular-nums" aria-live="polite">{selectedPages.size} selected</span>
              <div className="flex items-center gap-1">
                <Button size="sm" variant="ghost" onClick={selectAllPages}>
                  Select {searchResults ? 'matching' : 'all'}
                </Button>
                <IconButton label="Clear selection" size="sm" tooltip={false} onClick={clearPageSelection} icon={<X className="w-4 h-4" />} />
              </div>
            </div>
            {/* Icons only when there's room: the desktop sidebar defaults to 256px, which
                leaves ~68px per button, too narrow for an icon plus "Download". */}
            <div className={`grid gap-1 ${bulkIcons ? 'grid-cols-3' : 'grid-cols-[1fr_1.3fr_1fr]'}`}>
              <Button size={!isDesktop ? 'touch' : bulkIcons ? 'sm' : 'xs'} variant="primary" onClick={() => setShowBulkMoveDialog(true)}
                icon={bulkIcons ? <MoveRight className="w-3.5 h-3.5" /> : undefined}>Move</Button>
              <Button size={!isDesktop ? 'touch' : bulkIcons ? 'sm' : 'xs'} variant="secondary" onClick={handleBulkDownloadPages}
                icon={bulkIcons ? <Download className="w-3.5 h-3.5" /> : undefined}>Download</Button>
              <Button size={!isDesktop ? 'touch' : bulkIcons ? 'sm' : 'xs'} variant="danger" onClick={() => setArchiveTarget({ paths: Array.from(selectedPages), mode: 'bulk' })}
                icon={bulkIcons ? <Trash2 className="w-3.5 h-3.5" /> : undefined}>Archive</Button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-0 mt-2">

        {searchResults !== null ? (
          <div className="flex flex-col">
            {/* Tag filter row */}
            {resultTags.length > 0 && (
              <div className="flex flex-wrap gap-1 px-3 py-2 border-b border-line bg-surface-muted/50">
                <span className="text-xs text-fg-muted self-center mr-1">Filter by tag</span>
                {resultTags.map(tag => (
                  <button
                    key={tag}
                    onClick={() =>
                      setTagFilter(prev =>
                        prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
                      )
                    }
                    aria-pressed={tagFilter.includes(tag)}
                    className={`focus-ring text-xs font-medium h-6 px-2 rounded-control border transition-colors ${
                      tagFilter.includes(tag)
                        ? 'bg-accent border-accent text-white'
                        : 'bg-surface border-line text-fg-muted hover:text-fg hover:border-fg-subtle'
                    }`}
                  >
                    {tagFilter.includes(tag) ? `${tag} ×` : tag}
                  </button>
                ))}
              </div>
            )}
            {/* Results list */}
            <div className="divide-y divide-gray-50/50 dark:divide-gray-800/50">
              {searchResults.length === 0 ? (
                <p className="text-sm text-fg-muted px-4 py-6">No pages match.</p>
              ) : (
                searchResults.map(entry => (
                  <div 
                    key={entry.path}
                    className="group flex items-start px-3 hover:bg-surface-muted transition-colors"
                    onMouseEnter={() => setHoveredPage(entry.path)}
                    onMouseLeave={() => setHoveredPage(null)}
                  >
                    <div className="w-6 shrink-0 flex justify-start items-start pt-3.5">
                      {(hoveredPage === entry.path || selectedPages.size > 0 || isBulkMode) && (
                        <input
                          type="checkbox"
                          checked={selectedPages.has(entry.path)}
                          onChange={() => togglePageSelection(entry.path)}
                          onClick={e => e.stopPropagation()}
                          className="w-4 h-4 accent-blue-600 cursor-pointer shadow-sm hover:scale-110 transition-transform"
                        />
                      )}
                    </div>
                    <button
                      onClick={() => { fetchPageContent(entry.path); setSearchQuery(''); setTagFilter([]); }}
                      className="focus-ring flex-1 text-left py-2.5 min-w-0 pr-1 rounded-control"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="flex items-center gap-2 min-w-0">
                          <UnreadDot show={isUnread(entry.path) && selectedPage !== entry.path} />
                          <span className={`text-sm text-fg leading-tight truncate ${isUnread(entry.path) && selectedPage !== entry.path ? 'font-semibold' : 'font-medium'}`}>
                            {highlightMatch(entry.title, searchQuery)}
                          </span>
                        </span>
                        <Badge>{(t => t.charAt(0).toUpperCase() + t.slice(1))(entityTypes[entry.entity_type]?.singular || entry.entity_type)}</Badge>
                      </div>
                      {entry.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 mb-1">
                          {entry.tags.map(t => <Badge key={t} tone="accent">{t}</Badge>)}
                        </div>
                      )}
                      <p className="text-xs text-fg-muted line-clamp-2 leading-relaxed">
                        {highlightMatch(entry.content_preview, searchQuery)}
                      </p>
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <>
        {(totalUnreadCount > 0 || showUnreadOnly) && (
          <div className="flex items-center justify-between gap-2 px-3 pb-1">
            <button
              onClick={showUnreadOnly ? closeUnreadFilter : openUnreadFilter}
              aria-pressed={showUnreadOnly}
              className={`focus-ring inline-flex items-center gap-2 h-7 px-2.5 rounded-control text-xs font-medium tabular-nums transition-colors ${
                showUnreadOnly
                  ? 'bg-blue-600 text-white hover:bg-blue-500'
                  : 'bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50'
              }`}
              title={showUnreadOnly ? 'Back to all pages' : 'Show only unread pages'}
            >
              {!showUnreadOnly && <span className="block w-2 h-2 rounded-full bg-blue-500 dark:bg-blue-400" aria-hidden="true" />}
              Unread · {totalUnreadCount}
              {showUnreadOnly && <X className="w-3.5 h-3.5" aria-hidden="true" />}
            </button>
            {showUnreadOnly && totalUnreadCount > 0 && (
              <Button size="sm" variant="ghost" onClick={() => (totalUnreadCount > 20 ? setShowMarkAllConfirm(true) : handleMarkAllRead())}>
                Mark all read
              </Button>
            )}
          </div>
        )}
        {/* Unread list, or the collapsible tree */}
        {showUnreadOnly ? (
          unreadList.length === 0 ? (
            <p className="px-4 py-6 text-sm text-fg-muted">You're all caught up.</p>
          ) : (
            <ul className="px-2 pt-1 space-y-px">
              {unreadList.map(({ path, sectionName }) => {
                const meta = pagesMetadata[path];
                const unread = isUnread(path) && selectedPage !== path;
                return (
                  <li key={path}>
                    <button
                      onClick={() => fetchPageContent(path)}
                      className={`focus-ring w-full text-left px-2 py-1.5 rounded-control text-sm transition-colors flex items-start gap-2.5 ${
                        selectedPage === path
                          ? 'bg-accent-soft text-accent-fg'
                          : 'hover:bg-surface-muted text-fg'
                      }`}
                    >
                      <span className="pt-1.5"><UnreadDot show={unread} /></span>
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate leading-5 ${unread ? 'font-semibold' : ''}`}>
                          {pageLabel(path)}
                        </span>
                        <span className="flex items-center gap-1.5 text-xs text-fg-subtle">
                          <span className="truncate">{sectionName}</span>
                          <span aria-hidden="true">·</span>
                          <span className={meta?.change === 'created' ? 'text-green-600 dark:text-green-400' : ''}>
                            {meta?.change === 'created' ? 'New' : 'Updated'}
                          </span>
                          {meta?.changed_at && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums shrink-0">{timeAgo(meta.changed_at)}</span>
                            </>
                          )}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : Object.keys(entityTypes).length === 0 ? (
          <p className="px-4 py-6 text-sm text-fg-muted">No pages yet. Add a source and ingest it to create pages.</p>
        ) : (
          <div className="px-2 pt-1 space-y-px">
            <button
              onClick={() => fetchPageContent('_meta/index.md')}
              aria-current={selectedPage === '_meta/index.md' ? 'page' : undefined}
              className={`focus-ring w-full text-left px-2 h-8 rounded-control text-ui font-medium transition-colors flex items-center gap-2 ${
                selectedPage === '_meta/index.md'
                  ? 'bg-accent-soft text-accent-fg'
                  : 'hover:bg-surface-muted text-fg-muted hover:text-fg'
              }`}
            >
              <List className="w-4 h-4 shrink-0" aria-hidden="true" />
              Index
            </button>
            {Object.entries(entityTypes).map(([section, typeData]) => {
              const sectionPages = pageTree[section] || [];
              const unreadCount = sectionPages.filter(
                p => pagesMetadata[p]?.read === false
              ).length;
              return (
                <div key={section} id={`wiki-section-${section}`} className="scroll-mt-2">
                  <div className="flex items-center group/section mt-1">
                    <button
                      onClick={() => { toggleSection(section); setSelectedFolder(section) }}
                      aria-expanded={!!expandedSections[section]}
                      className={`focus-ring flex-1 min-w-0 text-left px-2 h-8 flex items-center gap-1.5 text-ui font-medium rounded-control transition-colors hover:bg-surface-muted ${
                        selectedFolder === section ? 'text-fg' : 'text-fg-muted hover:text-fg'
                      }`}
                    >
                      <ChevronRight className={`w-4 h-4 shrink-0 text-fg-subtle transition-transform ${expandedSections[section] ? 'rotate-90' : ''}`} aria-hidden="true" />
                      <span className="truncate">{typeData.name || section}</span>
                      <span className="ml-auto flex items-center gap-1.5 shrink-0">
                        {unreadCount > 0 && <Badge tone="solid" title={`${unreadCount} unread`}>{unreadCount}</Badge>}
                        <span className="text-xs font-normal text-fg-subtle tabular-nums">{sectionPages.length}</span>
                      </span>
                    </button>
                    <div className="flex items-center opacity-0 group-hover/section:opacity-100 focus-within:opacity-100 transition-opacity">
                      <IconButton
                        label={`Rename ${typeData.name || section}`}
                        size="sm"
                        tooltip={false}
                        onClick={() => { setRenamingFolder(section); setRenameFolderValue(section); }}
                        icon={<Pencil className="w-3.5 h-3.5" />}
                      />
                      <IconButton
                        label={`Delete ${typeData.name || section}`}
                        size="sm"
                        variant="danger"
                        tooltip={false}
                        onClick={() => handleDeleteFolder(section)}
                        icon={<Trash2 className="w-3.5 h-3.5" />}
                      />
                    </div>
                  </div>

                  {/* Inline rename input */}
                  {renamingFolder === section && (
                    <div className="flex items-center gap-1 px-2 py-1">
                      <Input
                        autoFocus
                        aria-label="Folder name"
                        value={renameFolderValue}
                        onChange={e => setRenameFolderValue(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') handleRenameFolder(section);
                          if (e.key === 'Escape') setRenamingFolder(null);
                        }}
                        className="h-7 text-ui"
                      />
                      <Button size="sm" variant="primary" onClick={() => handleRenameFolder(section)}>Save</Button>
                      <Button size="sm" variant="ghost" onClick={() => setRenamingFolder(null)}>Cancel</Button>
                    </div>
                  )}

                  {expandedSections[section] && sectionPages.length > 0 && (
                    <ul className="space-y-px mb-1">
                      {sectionPages.map(pagePath => (
                        <li
                          key={pagePath}
                          className="relative group flex flex-col"
                          onMouseEnter={() => setHoveredPage(pagePath)}
                          onMouseLeave={() => setHoveredPage(null)}
                        >
                          <div className="flex items-center">
                            {(hoveredPage === pagePath || selectedPages.size > 0 || isBulkMode) && (
                              <input
                                type="checkbox"
                                aria-label={`Select ${pageLabel(pagePath)}`}
                                checked={selectedPages.has(pagePath)}
                                onChange={() => togglePageSelection(pagePath)}
                                onClick={e => e.stopPropagation()}
                                className="absolute left-2 z-10 w-3.5 h-3.5 accent-blue-600 cursor-pointer"
                              />
                            )}
                            <button
                              onClick={() => fetchPageContent(pagePath)}
                              aria-current={selectedPage === pagePath ? 'page' : undefined}
                              className={`focus-ring w-full min-h-8 text-left py-1.5 pl-7 pr-8 rounded-control text-sm transition-colors flex items-center ${
                                selectedPage === pagePath
                                  ? 'bg-accent-soft text-accent-fg font-medium'
                                  : 'hover:bg-surface-muted text-fg'
                              }`}
                            >
                              <span className="w-3 mr-2 flex-shrink-0 flex items-center justify-center">
                                <UnreadDot show={pagesMetadata[pagePath]?.read === false && selectedPage !== pagePath} />
                              </span>
                              <span className={`line-clamp-2 leading-5 break-words${
                                pagesMetadata[pagePath]?.read === false && selectedPage !== pagePath ? ' font-semibold' : ''
                              }`}>
                                {pageLabel(pagePath)}
                              </span>
                            </button>
                            {renamingPage !== pagePath && (
                              <IconButton
                                label={`Rename ${pageLabel(pagePath)}`}
                                size="sm"
                                tooltip={false}
                                className="absolute right-0.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                                onClick={() => {
                                  setRenamingPage(pagePath);
                                  setRenamePageValue(pagePath.split('/').pop()?.replace('.md', '').replace(/-/g, ' ') || '');
                                }}
                                icon={<Pencil className="w-3.5 h-3.5" />}
                              />
                            )}
                          </div>
                          {renamingPage === pagePath && (
                            <div className="pl-7 pr-1 py-1 flex items-center gap-1">
                              <Input
                                aria-label="New page name"
                                value={renamePageValue}
                                onChange={(e) => setRenamePageValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleRenamePage(pagePath);
                                  if (e.key === 'Escape') { setRenamingPage(null); setRenamePageValue(''); }
                                }}
                                autoFocus
                                className="h-7 text-ui"
                              />
                              <Button size="sm" variant="primary" onClick={() => handleRenamePage(pagePath)}>Save</Button>
                              <Button size="sm" variant="ghost" onClick={() => { setRenamingPage(null); setRenamePageValue(''); }}>Cancel</Button>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
          </>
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

      {/* Main Content - Markdown View */}
      <div className={`flex-grow overflow-y-auto bg-white dark:bg-gray-900 flex-col relative ${!isDesktop && (showMobileList || showChat) ? 'hidden' : 'flex'} ${!isDesktop ? 'pb-24' : ''}`}>
        {/* Navigation Header */}
        <div className="hidden lg:flex border-b border-line px-6 h-14 shrink-0 items-center justify-between gap-4 sticky top-0 bg-surface/85 backdrop-blur-sm z-10">
          <div className="flex items-center gap-1 min-w-0">
            <IconButton
              label="Back"
              disabled={historyStack.length === 0 || isEditing}
              onClick={handleBack}
              icon={<ArrowLeft className="w-4 h-4" />}
            />
            <IconButton
              label="Forward"
              disabled={forwardStack.length === 0 || isEditing}
              onClick={handleForward}
              icon={<ArrowRight className="w-4 h-4" />}
            />
            {selectedPage && (
              <span className="ml-2 flex items-center gap-1.5 text-sm min-w-0">
                {pageTree && selectedPage.includes('/') && entityTypes[selectedPage.split('/')[0]] && (
                  <>
                    <span className="text-fg-muted shrink-0">{entityTypes[selectedPage.split('/')[0]].name}</span>
                    <span className="text-fg-subtle" aria-hidden="true">/</span>
                  </>
                )}
                <span className="font-medium text-fg truncate">{pageLabel(selectedPage)}</span>
              </span>
            )}
          </div>

          {selectedPage && (
            <div className="flex items-center gap-1 shrink-0">
              {selectedPages.size === 0 && (
                <>
                  {isEditing ? (
                    <>
                      <Button variant="ghost" disabled={isSaving} onClick={() => { setIsEditing(false); setEditedContent(content || ''); }}>
                        Cancel
                      </Button>
                      <Button variant="success" loading={isSaving} onClick={handleSave} icon={<Save className="w-4 h-4" />}>
                        Save
                      </Button>
                    </>
                  ) : RAW_EDIT_ENABLED && !isSystemPage ? (
                    <Button variant="secondary" onClick={() => setIsEditing(true)} icon={<Edit3 className="w-4 h-4" />}>
                      Edit
                    </Button>
                  ) : null}
                  {!isEditing && (
                    <span className="flex items-center gap-0.5 ml-1 pl-1 border-l border-line">
                      <IconButton label="Download page" onClick={handleDownload} icon={<Download className="w-4 h-4" />} />
                      <IconButton label="Move to folder" onClick={() => setShowMoveDialog(true)} icon={<MoveRight className="w-4 h-4" />} />
                      <IconButton label="Archive page" variant="danger" loading={isDeleting} onClick={handleDelete} icon={<Trash2 className="w-4 h-4" />} />
                    </span>
                  )}
                </>
              )}
              {selectedPages.size > 0 && <Badge tone="warning">Bulk mode active</Badge>}
            </div>
          )}
        </div>

        <div className="px-5 py-6 sm:px-8 sm:py-8 flex-grow pb-28 lg:pb-8 min-w-0 overflow-x-hidden">
          {contentLoading ? (
            <div className="flex items-center justify-center h-full text-sm text-fg-muted" role="status">
              <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading page…
            </div>
          ) : isEditing ? (
            // The editor themes itself natively; this replaces the old invert/hue-rotate hack.
            <div data-color-mode={document.documentElement.classList.contains('dark') ? 'dark' : 'light'} className="w-full h-full min-h-[500px]">
              <MDEditor
                value={editedContent}
                onChange={(val) => setEditedContent(val || '')}
                height="100%"
                preview="edit"
                className="w-full h-full"
              />
            </div>
          ) : content ? (
            <>
            {selectedPage && !isEditing && !isSystemPage && (
              <div className="max-w-4xl mx-auto flex flex-wrap items-center gap-1.5 mb-5">
                {pageTags.map(tag => (
                  <span key={tag}
                        className="inline-flex items-center gap-0.5 h-6 pl-2 pr-0.5 rounded-control bg-accent-soft text-accent-fg text-xs font-medium">
                    {tag}
                    <button onClick={() => handleRemoveTag(tag)}
                            aria-label={`Remove tag ${tag}`}
                            className="focus-ring inline-flex items-center justify-center w-5 h-5 rounded-control hover:bg-accent/15">
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
                {addingTag ? (
                  <div className="relative">
                    <input
                      autoFocus
                      value={newTagInput}
                      onChange={e => setNewTagInput(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') handleAddTag(newTagInput);
                        if (e.key === 'Escape') { setAddingTag(false); setNewTagInput(''); }
                      }}
                      placeholder="Tag name"
                      aria-label="New tag"
                      className="focus-ring h-6 w-32 text-xs bg-surface border border-line rounded-control px-2 text-fg placeholder:text-fg-subtle"
                      list="tag-vocab"
                    />
                    <datalist id="tag-vocab">
                      {tagVocabulary
                        .filter(t => !pageTags.includes(t))
                        .map(t => <option key={t} value={t} />)}
                    </datalist>
                  </div>
                ) : (
                  <button onClick={() => setAddingTag(true)}
                          className="focus-ring inline-flex items-center gap-1 h-6 px-2 rounded-control text-xs font-medium text-fg-muted hover:text-fg hover:bg-surface-muted border border-dashed border-line">
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    Add tag
                  </button>
                )}
                {/* AI suggestion chips */}
                {suggestedTags.map(tag => (
                  <span key={tag} className="inline-flex items-center gap-1 h-6 pl-2 pr-0.5 rounded-control bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400 text-xs font-medium border border-dashed border-green-300 dark:border-green-800">
                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                    {tag}
                    <button onClick={() => handleAcceptSuggestedTag(tag)}
                            className="focus-ring ml-0.5 h-5 px-1.5 rounded-control font-semibold hover:bg-green-600/15">Add</button>
                    <button onClick={() => setSuggestedTags(prev => prev.filter(t => t !== tag))}
                            aria-label={`Dismiss suggested tag ${tag}`}
                            className="focus-ring inline-flex items-center justify-center w-5 h-5 rounded-control hover:bg-green-600/15">
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="wiki-doc prose prose-slate dark:prose-invert max-w-4xl mx-auto break-words">
              {(() => {
                 const { tags, content: fullBody } = parseFrontmatter(content);
                 // The notes section is shown as its own editable box below the page.
                 const showNotes = !isEditing && !isSystemPage && !!selectedPage;
                 const { body: cleanContent, notes } = showNotes ? splitInternalNotes(fullBody) : { body: fullBody, notes: '' };
                 const correctAsOf = asOfDate(cleanContent);
                 // The page title is shown first, above the details box, so it is
                 // the first thing you see. Only a title at the very top moves.
                 const titleMatch = cleanContent.match(/^\s*#[ \t]+[^\n]*(?:\n|$)/);
                 const titleLine = titleMatch ? titleMatch[0].trim() : '';
                 const bodyContent = titleMatch ? cleanContent.slice(titleMatch[0].length) : cleanContent;
                 const showFallbackTitle = !titleMatch && !isSystemPage && !/^#[ \t]/m.test(cleanContent);
                 const mdComponents: Components = {
                   // The title gets a tile showing what kind of page this is.
                   h1: ({ node, ...props }) => {
                     const TypeIcon = typeIcon(selectedPage?.split('/')[0] ?? '');
                     return (
                       <div className="wiki-title-row">
                         <span className="wiki-type-tile" aria-hidden="true"><TypeIcon /></span>
                         <h1 {...props} />
                       </div>
                     );
                   },
                   h2: ({ node, children, ...props }) => {
                     const Icon = sectionIcon(String(React.Children.toArray(children).join('')));
                     return <h2 {...props}>{Icon && <Icon className="wiki-h2-icon" aria-hidden="true" />}{children}</h2>;
                   },
                   // Imported pages carry wide tables — a job's people roster is
                   // five columns and some role titles run to 48 characters — so
                   // they scroll inside their own box rather than overflowing the
                   // prose column. The box carries the border and shadow; see
                   // wiki-doc.css.
                   table: ({ node, ...props }) => (
                     <div className="wiki-table-scroll">
                       <table {...props} />
                     </div>
                   ),
                   // Status tokens are written as inline code by the ingest
                   // (`staff (UK)`, `freelance`) because markdown cannot carry an
                   // attribute. Tag them here so the stylesheet can show staff in
                   // the accent colour and leave freelance grey — freelance is the
                   // default on a callsheet, so staff is the exception worth
                   // noticing.
                   code: ({ node, children, ...props }) => {
                     const text = String(children);
                     const badge = /^staff\b/i.test(text)
                       ? 'staff'
                       : /^freelance$/i.test(text)
                       ? 'freelance'
                       : undefined;
                     return <code {...props} data-badge={badge}>{children}</code>;
                   },
                   a: ({ node, ...props }) => {
                     const isInternal = props.href?.startsWith('#');
                     if (isInternal) {
                       const ref = props.href?.slice(1); // e.g. "clients__louis-vuitton"
                       const pagePath = ref?.replace('__', '/') + '.md'; // "clients/louis-vuitton.md"
                       return (
                         <a
                           {...props}
                           onClick={(e) => {
                             e.preventDefault();
                             if (pagePath) fetchPageContent(pagePath);
                           }}
                           className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer font-medium"
                         >
                           {props.children}
                         </a>
                       );
                     }
                     return (
                       <a 
                         {...props} 
                         className="text-blue-600 dark:text-blue-400 hover:underline" 
                         target="_blank" 
                         rel="noopener noreferrer" 
                       />
                     );
                   }
                 };
                 return (
                   <>
                     {titleLine ? (
                       <div className="mb-6">
                         <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>
                           {processWikiLinks(titleLine, pageTree)}
                         </ReactMarkdown>
                       </div>
                     ) : showFallbackTitle && selectedPage && (
                       // Most imported pages (companies, contacts…) have no '# Title'
                       // line, only a name in the details, so show the page's name.
                       <div className="mb-6">
                         <div className="wiki-title-row">
                           <span className="wiki-type-tile" aria-hidden="true">
                             {React.createElement(typeIcon(selectedPage.split('/')[0]))}
                           </span>
                           <h1>{pageLabel(selectedPage)}</h1>
                         </div>
                       </div>
                     )}
                     {correctAsOf && (
                       <p className="not-prose text-xs text-fg-muted mb-3">
                         Information correct as of <span className="font-medium text-fg">{correctAsOf}</span>
                       </p>
                     )}
                     {tags.length > 0 && (
                       // Page details as a two-column property list (Notion/Linear style)
                       // rather than uppercase chips. Keys are shown in sentence case.
                       <dl className="not-prose grid grid-cols-[minmax(6rem,auto)_1fr] sm:grid-cols-[9rem_1fr] gap-x-4 gap-y-1.5 mb-8 px-4 py-3 rounded-surface border border-line bg-surface-muted/60 text-sm">
                         {tags.map((t, idx) => (
                           <React.Fragment key={idx}>
                             <dt className="text-fg-muted truncate py-0.5" title={t.key}>
                               {(k => k.charAt(0).toUpperCase() + k.slice(1))(t.key.replace(/_/g, ' '))}
                             </dt>
                             <dd className="min-w-0 py-0.5 flex items-center flex-wrap">
                               {isEditing
                                 ? <span className="text-fg">{renderFrontmatterValue(t.value)}</span>
                                 : frontmatterValue(t.key, t.value)
                               }
                             </dd>
                           </React.Fragment>
                         ))}
                       </dl>
                     )}
                     <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>
                       {processWikiLinks(bodyContent, pageTree)}
                     </ReactMarkdown>
                     {showNotes && selectedPage && (
                       <InternalNotes
                         pagePath={selectedPage}
                         notes={notes}
                         onSaved={(path, newContent) => {
                           // Only refresh the view if the reader is still on that page.
                           if (path === selectedPageRef.current) {
                             setContent(newContent);
                             setEditedContent(newContent);
                           }
                         }}
                       />
                     )}
                   </>
                 );
              })()}

              {/* Backlinks Section */}
              {backlinks.length > 0 && (
                <section className="not-prose mt-12 pt-6 border-t border-line" aria-labelledby="linked-mentions">
                  <h3 id="linked-mentions" className="text-sm font-semibold text-fg mb-3 flex items-center gap-2">
                    <Link2 className="w-4 h-4 text-fg-subtle" aria-hidden="true" />
                    Linked mentions
                    <span className="text-xs font-normal text-fg-subtle tabular-nums">{backlinks.length}</span>
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {backlinks.map((link) => (
                      <button
                        key={link}
                        onClick={() => fetchPageContent(link)}
                        className="focus-ring text-left px-3 py-2.5 rounded-surface border border-line hover:border-accent/40 hover:bg-accent-soft/50 transition-colors group"
                      >
                        <div className="text-sm font-medium text-fg group-hover:text-accent-fg truncate">
                          {pageLabel(link)}
                        </div>
                        <div className="text-xs text-fg-subtle mt-0.5 truncate">
                          {entityTypes[link.split('/')[0]]?.name || 'Page'}
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
            </>
          ) : (
            <div>
              <div className="max-w-2xl mx-auto px-1 sm:px-2 py-2 sm:py-6">
                {/* Hero */}
                <div className="flex flex-col items-center text-center">
                  <img
                    src={octopusMascot}
                    alt=""
                    className="w-32 h-32 sm:w-40 sm:h-40 mb-4 shrink-0 drop-shadow-md dark:drop-shadow-none"
                  />
                  <h1 className="text-2xl font-semibold text-fg tracking-tight">
                    {totalPageCount === 0 ? 'Welcome to your knowledge base' : 'Welcome to Faragopedia'}
                  </h1>
                  <p className="text-sm text-fg-muted mt-2 max-w-md leading-relaxed">
                    {totalPageCount === 0
                      ? 'Faragopedia turns your source documents into a structured, linked knowledge base. Import files or create a page to get started.'
                      : "Your team's structured, linked knowledge base. Every source document ingested here becomes a searchable, cross-referenced page. Pick a page, or ask the AI chat about anything below."}
                  </p>
                </div>

                {totalPageCount === 0 ? (
                  <div className="flex flex-wrap items-center justify-center gap-2 mt-6">
                    <Button variant="primary" icon={<FilePlus className="w-4 h-4" />} onClick={() => setShowNewPageMenu(true)}>New page</Button>
                    <Button variant="secondary" icon={<Upload className="w-4 h-4" />} disabled={!selectedFolder}
                      title={selectedFolder ? 'Import markdown files' : 'Select a folder first'}
                      onClick={() => selectedFolder && setShowImportModal(true)}>Import pages</Button>
                  </div>
                ) : (
                  <>
                    {/* Simon's disclaimer (feedback #9) */}
                    <div className="mt-6 flex gap-2.5 text-left text-xs text-amber-900 dark:text-amber-200/90 leading-relaxed border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 rounded-surface px-3 py-2.5">
                      <Info className="w-4 h-4 shrink-0 mt-px text-amber-600 dark:text-amber-400" aria-hidden="true" />
                      <p>{HOMEPAGE_DISCLAIMER}</p>
                    </div>

                    {/* Sections */}
                    <section className="mt-8" aria-labelledby="home-sections">
                      <div className="flex items-baseline justify-between gap-2 mb-2">
                        <h2 id="home-sections" className="text-sm font-semibold text-fg">Sections</h2>
                        <p className="text-xs text-fg-muted tabular-nums">
                          {totalPageCount} page{totalPageCount !== 1 ? 's' : ''} in {entityTypeCount} {entityTypeCount !== 1 ? 'sections' : 'section'}
                          {totalUnreadCount > 0 && (
                            <>
                              {' · '}
                              <button onClick={openUnreadFilter} className="focus-ring rounded-control text-accent-fg hover:underline font-medium">
                                {totalUnreadCount} unread
                              </button>
                            </>
                          )}
                        </p>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {sectionStats.map(stat => (
                          <button
                            key={stat.section}
                            onClick={() => openSection(stat.section)}
                            className="focus-ring text-left rounded-surface border border-line bg-surface px-3 py-2.5 hover:bg-surface-muted hover:border-fg-subtle/40 transition-colors"
                          >
                            <span className="block text-sm font-medium text-fg truncate">{stat.name}</span>
                            <span className="mt-1 flex items-center gap-1.5 text-xs text-fg-muted tabular-nums">
                              {stat.total} page{stat.total !== 1 ? 's' : ''}
                              {stat.unread > 0 && <Badge tone="solid">{stat.unread} unread</Badge>}
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>

                    {/* Recently updated: pages ingest or lint wrote, newest first */}
                    {recentPages.length > 0 && (
                      <section className="mt-8" aria-labelledby="home-recent">
                        <div className="flex items-baseline justify-between gap-2 mb-2">
                          <h2 id="home-recent" className="text-sm font-semibold text-fg">Recently updated</h2>
                          {totalUnreadCount > 0 && (
                            <button onClick={openUnreadFilter} className="focus-ring rounded-control text-xs text-accent-fg hover:underline font-medium">
                              Show unread
                            </button>
                          )}
                        </div>
                        <ul className="rounded-surface border border-line divide-y divide-line overflow-hidden">
                          {recentPages.map(({ path, section }) => {
                            const meta = pagesMetadata[path];
                            const unread = isUnread(path);
                            return (
                              <li key={path}>
                                <button
                                  onClick={() => fetchPageContent(path)}
                                  className="focus-ring w-full text-left px-3 py-2.5 flex items-center gap-2.5 bg-surface hover:bg-surface-muted transition-colors"
                                >
                                  <UnreadDot show={unread} />
                                  <span className="min-w-0 flex-1">
                                    <span className={`block text-sm truncate ${unread ? 'font-semibold text-fg' : 'text-fg'}`}>{pageLabel(path)}</span>
                                    <span className="block text-xs text-fg-subtle truncate">
                                      {entityTypes[section]?.name || section} · {meta?.change === 'created' ? 'New' : 'Updated'}
                                    </span>
                                  </span>
                                  <span className="text-xs text-fg-subtle tabular-nums shrink-0">{timeAgo(meta?.changed_at)}</span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    )}
                  </>
                )}

                {/* Tips */}
                <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-2 text-left">
                  {[
                    { icon: <Link2 className="w-4 h-4" />, text: <>Use <code className="text-fg">[[Page Name]]</code> to link pages together.</> },
                    { icon: <Tags className="w-4 h-4" />, text: <>Tag pages to filter and organise them as the knowledge base grows.</> },
                    { icon: <Sparkles className="w-4 h-4" />, text: <>Open the AI chat to ask about anything in the knowledge base.</> },
                  ].map((tip, i) => (
                    <div key={i} className="flex items-start gap-2.5 rounded-surface bg-surface-muted/60 px-3 py-2.5">
                      <span className="text-fg-subtle mt-0.5 shrink-0" aria-hidden="true">{tip.icon}</span>
                      <p className="text-xs text-fg-muted leading-relaxed">{tip.text}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Floating Chat Button for Main Content */}
        {!showChat && selectedPage && (
          <Fab
            label="Open AI Chat"
            className="fixed bottom-6 right-6"
            onClick={() => setShowChat(true)}
            icon={<MessageSquare className="w-5 h-5" />}
          />
        )}
      </div>

      {/* Chat Drag Handle Gutter */}
      {isDesktop && showChat && (
        <div
          onMouseDown={handleChatMouseDown}
          className="w-1 bg-transparent hover:bg-blue-400 cursor-col-resize transition-colors z-20 flex-shrink-0"
        />
      )}

      {/* Right Sidebar - Chat Panel */}
      {showChat && (
        <div 
          className={`border-l border-line bg-surface flex-col flex-shrink-0 relative ${!isDesktop ? 'fixed inset-0 w-full z-50 flex' : 'flex'}`}
          style={isDesktop ? { width: chatWidth } : undefined}
        >
          <ChatPanel
            onLinkClick={(path) => { setShowChat(false); fetchPageContent(path); }}
            onClose={() => setShowChat(false)}
            closeStyle={isDesktop ? 'close' : 'back'}
          />
        </div>
      )}

      {/* Floating Mobile Toggle Button */}
      {!isDesktop && !showMobileList && !showChat && (
        <Fab
          label="Back to Pages List"
          className="fixed bottom-6 left-6"
          onClick={() => setShowMobileList(true)}
          icon={<ArrowLeft className="w-5 h-5" />}
        />
      )}

      {/* Floating Mobile Bulk Mode Button */}
      {!isDesktop && showMobileList && selectedPages.size === 0 && !isBulkMode && (
        <Fab
          label="Enter Bulk Mode"
          className="fixed bottom-6 right-6"
          onClick={() => setIsBulkMode(true)}
          icon={<ListChecks className="w-5 h-5" />}
        />
      )}

      {/* Floating Mobile Action Menu */}
      {!isDesktop && !showMobileList && !showChat && selectedPage && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center">
          {showActionMenu && (
            selectedPages.size === 0 ? (
              showMobileRenameInput ? (
                <ActionMenu title="Rename page">
                  <div className="p-2 flex flex-col gap-2">
                    <Input
                      aria-label="New page name"
                      value={renamePageValue}
                      onChange={(e) => setRenamePageValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && selectedPage) handleRenamePage(selectedPage);
                        if (e.key === 'Escape') { setShowMobileRenameInput(false); setRenamePageValue(''); }
                      }}
                      autoFocus
                      className="h-10"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <Button size="lg" variant="ghost" onClick={() => { setShowMobileRenameInput(false); setRenamePageValue(''); }}>Cancel</Button>
                      <Button size="lg" variant="primary" onClick={() => selectedPage && handleRenamePage(selectedPage)}>Save</Button>
                    </div>
                  </div>
                </ActionMenu>
              ) : (
                <ActionMenu title={selectedPage ? pageLabel(selectedPage) : undefined}>
                  {isEditing ? (
                    <>
                      <ActionMenuItem tone="success" icon={<Save className="w-4 h-4" />} loading={isSaving}
                        onClick={() => { handleSave(); setShowActionMenu(false); }}>Save</ActionMenuItem>
                      <ActionMenuItem icon={<X className="w-4 h-4" />} disabled={isSaving}
                        onClick={() => { setIsEditing(false); setEditedContent(content || ''); setShowActionMenu(false); }}>Cancel editing</ActionMenuItem>
                    </>
                  ) : RAW_EDIT_ENABLED ? (
                    <ActionMenuItem icon={<Edit3 className="w-4 h-4" />} onClick={() => { setIsEditing(true); setShowActionMenu(false); }}>Edit</ActionMenuItem>
                  ) : null}
                  <ActionMenuItem icon={<Pencil className="w-4 h-4" />} onClick={() => {
                    if (selectedPage) setRenamePageValue(selectedPage.split('/').pop()?.replace('.md', '').replace(/-/g, ' ') || '');
                    setShowMobileRenameInput(true);
                  }}>Rename</ActionMenuItem>
                  <ActionMenuItem icon={<Download className="w-4 h-4" />} onClick={() => { handleDownload(); setShowActionMenu(false); }}>Download</ActionMenuItem>
                  <ActionMenuItem tone="danger" icon={<Trash2 className="w-4 h-4" />} loading={isDeleting}
                    onClick={() => { handleDelete(); setShowActionMenu(false); }}>Archive</ActionMenuItem>
                </ActionMenu>
              )
            ) : (
              <ActionMenu title={`${selectedPages.size} selected`}>
                <ActionMenuItem tone="accent" icon={<MoveRight className="w-4 h-4" />} onClick={() => { setShowBulkMoveDialog(true); setShowActionMenu(false); }}>Move selected</ActionMenuItem>
                <ActionMenuItem icon={<Download className="w-4 h-4" />} onClick={() => { handleBulkDownloadPages(); setShowActionMenu(false); }}>Download selected</ActionMenuItem>
                <ActionMenuItem tone="danger" icon={<Trash2 className="w-4 h-4" />} onClick={() => { setArchiveTarget({ paths: Array.from(selectedPages), mode: 'bulk' }); setShowActionMenu(false); }}>Archive selected</ActionMenuItem>
              </ActionMenu>
            )
          )}
          
          <Fab
            label={showActionMenu ? 'Close actions' : 'Page actions'}
            aria-expanded={showActionMenu}
            onClick={() => setShowActionMenu(!showActionMenu)}
            icon={showActionMenu ? <X className="w-5 h-5" /> : <MoreVertical className="w-5 h-5" />}
          />
        </div>
      )}

      {/* New Folder Dialog */}
      {showNewFolderDialog && (
        <Dialog
          open
          onClose={() => setShowNewFolderDialog(false)}
          title="New folder"
          description="A folder is a section of the knowledge base, like Clients or Photographers."
          icon={<FolderPlus className="w-4 h-4" />}
          footer={
            <>
              <Button variant="ghost" onClick={() => setShowNewFolderDialog(false)}>Cancel</Button>
              <Button variant="primary" disabled={!newFolderName.trim() || !newFolderDisplayName.trim()} onClick={handleCreateFolder}>Create folder</Button>
            </>
          }
        >
          <div className="space-y-4">
            <Field label="Name" htmlFor="nf-name">
              <Input
                id="nf-name"
                value={newFolderDisplayName}
                onChange={e => {
                  setNewFolderDisplayName(e.target.value);
                  setNewFolderName(e.target.value.toLowerCase().replace(/\s+/g, '-'));
                }}
                placeholder="e.g. Stylists"
              />
            </Field>
            <Field label="Folder ID" hint="Used in page addresses. Filled in from the name." htmlFor="nf-id">
              <Input id="nf-id" value={newFolderName} onChange={e => setNewFolderName(e.target.value)} placeholder="e.g. stylists" className="font-mono text-ui text-fg-muted" />
            </Field>
            <Field label="Description" hint="Helps the AI decide what belongs in this folder." htmlFor="nf-desc">
              <Input id="nf-desc" value={newFolderDescription} onChange={e => setNewFolderDescription(e.target.value)} placeholder="e.g. Hair and makeup stylists we work with" />
            </Field>
          </div>
        </Dialog>
      )}

      {/* Move Page Dialog */}
      {showMoveDialog && selectedPage && (
        <Dialog
          open
          onClose={() => setShowMoveDialog(false)}
          size="sm"
          title="Move page"
          description={<>Move <span className="font-medium text-fg">{pageLabel(selectedPage)}</span> to another section.</>}
          icon={<MoveRight className="w-4 h-4" />}
          footer={<Button variant="ghost" onClick={() => setShowMoveDialog(false)}>Cancel</Button>}
        >
          <div className="flex flex-col gap-1">
            {Object.entries(entityTypes)
              .filter(([key]) => key !== selectedPage.split('/')[0])
              .map(([key, data]) => (
                <button
                  key={key}
                  onClick={() => handleMovePage(key)}
                  className="focus-ring w-full text-left px-3 h-10 text-sm rounded-control border border-line hover:bg-accent-soft hover:border-accent/40 hover:text-accent-fg text-fg transition-colors flex items-center justify-between"
                >
                  {data.name || key}
                  <MoveRight className="w-4 h-4 text-fg-subtle" aria-hidden="true" />
                </button>
              ))}
          </div>
        </Dialog>
      )}

      {error && (
        <ErrorToast message={error} onDismiss={() => setError(null)} />
      )}

      {showBulkMoveDialog && (
        <MoveDialog
          selectedCount={selectedPages.size}
          destinations={entityTypes}
          initialDestination={
            selectedPages.size > 0
              ? Array.from(selectedPages)[0].split('/')[0]
              : undefined
          }
          onConfirm={handleBulkMove}
          onClose={() => setShowBulkMoveDialog(false)}
        />
      )}

      {archiveTarget && (
        <ArchiveDialog
          paths={archiveTarget.paths}
          labelFor={pageLabel}
          busy={archiving}
          onConfirm={archivePages}
          onCancel={() => setArchiveTarget(null)}
        />
      )}

      {showMarkAllConfirm && (
        <ConfirmDialog
          title="Mark all as read?"
          message={`This clears the unread dot on ${totalUnreadCount} pages.`}
          confirmLabel="Mark all read"
          tone="primary"
          onConfirm={handleMarkAllRead}
          onCancel={() => setShowMarkAllConfirm(false)}
        />
      )}

      {showImportModal && selectedFolder && (
        <ImportWikiModal
          folder={selectedFolder}
          onClose={() => setShowImportModal(false)}
          onImported={fetchPages}
        />
      )}
      </div>
    </div>
  );
};

export default WikiView;
