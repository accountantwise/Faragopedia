import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { Loader2, Network, X, FileText, Search } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { IconButton } from './ui';
import { API_BASE } from '../config';
import '../wiki-doc.css';

interface GraphNode {
  id: string;
  title: string;
  group: string;
}

interface GraphEdge {
  source: string;
  target: string;
}

interface GraphGroup {
  id: string;
  name: string;
  description: string;
}

interface LinkGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  groups: GraphGroup[];
}

interface CurveLine {
  path: string;
  key: string;
}

// Cycled per group index. Hex values feed inline styles (SVG strokes, chip
// borders) because Tailwind cannot generate per-group classes dynamically.
const GROUP_PALETTE = [
  { dot: 'bg-blue-500', title: 'text-blue-600 dark:text-blue-400', stroke: '#2563eb', strokeDark: '#60a5fa' },
  { dot: 'bg-purple-500', title: 'text-purple-600 dark:text-purple-400', stroke: '#9333ea', strokeDark: '#c084fc' },
  { dot: 'bg-emerald-500', title: 'text-emerald-600 dark:text-emerald-400', stroke: '#059669', strokeDark: '#34d399' },
  { dot: 'bg-amber-500', title: 'text-amber-600 dark:text-amber-400', stroke: '#d97706', strokeDark: '#fbbf24' },
  { dot: 'bg-pink-500', title: 'text-pink-600 dark:text-pink-400', stroke: '#db2777', strokeDark: '#f472b6' },
  { dot: 'bg-cyan-500', title: 'text-cyan-600 dark:text-cyan-400', stroke: '#0891b2', strokeDark: '#22d3ee' },
];

// Docked reading-panel width; also used for the inner content so text does
// not reflow while the panel's outer width animates open/closed.
const PANEL_WIDTH = 'min(28rem, 85vw)';

const splitFrontmatter = (raw: string): { fields: [string, string][]; body: string } => {
  const match = raw.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) return { fields: [], body: raw };
  const fields: [string, string][] = [];
  for (const line of match[1].split('\n')) {
    const kv = line.match(/^(\w[\w-]*):\s*(.+)$/);
    if (!kv) continue;
    const value = kv[2].trim().replace(/^["']|["']$/g, '');
    if (value) fields.push([kv[1], value]);
  }
  return { fields, body: match[2] };
};

const LinkView: React.FC = () => {
  const [graph, setGraph] = useState<LinkGraph | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [lines, setLines] = useState<CurveLine[]>([]);
  const [measureTick, setMeasureTick] = useState(0);
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [pageContent, setPageContent] = useState<string | null>(null);
  const [pageLoading, setPageLoading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searchHaystacks, setSearchHaystacks] = useState<Map<string, string>>(new Map());

  const wrapperRef = useRef<HTMLDivElement>(null);
  const chipRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const panelBodyRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Hover takes display priority so hovering always responds, even while a
  // page is focused — a lingering focus must never make hover look dead.
  const activeId = hoverId ?? focusId;
  const mode: 'rest' | 'hover' | 'focus' = hoverId ? 'hover' : focusId ? 'focus' : 'rest';

  useEffect(() => {
    const fetchGraph = async () => {
      try {
        const res = await fetch(`${API_BASE}/pages/graph`);
        if (!res.ok) throw new Error('Failed to load link graph');
        const data: LinkGraph = await res.json();
        setGraph(data);
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    // Search index powers content search; non-fatal if unavailable (search
    // then falls back to matching titles/paths only).
    const fetchIndex = async () => {
      try {
        const res = await fetch(`${API_BASE}/search/index`);
        if (!res.ok) return;
        const data = await res.json();
        const map = new Map<string, string>();
        for (const p of data.pages ?? []) {
          const fmValues = Object.values(p.frontmatter ?? {}).map(v => String(v)).join(' ');
          map.set(p.path, `${p.title} ${p.path} ${(p.tags ?? []).join(' ')} ${fmValues} ${p.content_preview ?? ''}`.toLowerCase());
        }
        setSearchHaystacks(map);
      } catch {
        // non-fatal
      }
    };
    fetchGraph();
    fetchIndex();
  }, []);

  // Escape resets hover + focus (and thereby closes the reading panel).
  // Inputs handle their own Escape (clear the search) — skip those here.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      setFocusId(null);
      setHoverId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Chip positions shift when the window, sidebar, or reading panel resizes
  // the map area — remeasure curves whenever the wrapper changes size.
  // Keyed on `loading`: during the initial loading spinner the wrapper is
  // not mounted yet, so observing on first mount alone would observe nothing.
  useEffect(() => {
    const bump = () => setMeasureTick(t => t + 1);
    window.addEventListener('resize', bump);
    const observer = new ResizeObserver(bump);
    if (wrapperRef.current) observer.observe(wrapperRef.current);
    return () => {
      window.removeEventListener('resize', bump);
      observer.disconnect();
    };
  }, [loading]);

  // Track theme changes so SVG stroke hexes follow light/dark
  useEffect(() => {
    const observer = new MutationObserver(() =>
      setIsDark(document.documentElement.classList.contains('dark'))
    );
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  // Load the focused page's content into the reading panel
  useEffect(() => {
    if (!focusId) {
      setPageContent(null);
      setPageError(null);
      return;
    }
    let cancelled = false;
    setPageLoading(true);
    setPageError(null);
    fetch(`${API_BASE}/pages/${focusId}`)
      .then(res => {
        if (!res.ok) throw new Error('Failed to load page');
        return res.json();
      })
      .then((data: { content: string }) => {
        if (cancelled) return;
        setPageContent(data.content);
        panelBodyRef.current?.scrollTo({ top: 0 });
      })
      .catch((err: any) => {
        if (!cancelled) setPageError(err.message);
      })
      .finally(() => {
        if (!cancelled) setPageLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [focusId]);

  // Content search: keep only nodes whose indexed text matches the query.
  const visibleIds = useMemo(() => {
    if (!graph) return new Set<string>();
    const q = query.trim().toLowerCase();
    if (!q) return new Set(graph.nodes.map(n => n.id));
    const set = new Set<string>();
    for (const node of graph.nodes) {
      const haystack = searchHaystacks.get(node.id) ?? `${node.title} ${node.id}`.toLowerCase();
      if (haystack.includes(q)) set.add(node.id);
    }
    return set;
  }, [graph, query, searchHaystacks]);

  const visibleNodes = useMemo(
    () => graph?.nodes.filter(n => visibleIds.has(n.id)) ?? [],
    [graph, visibleIds],
  );
  const visibleEdges = useMemo(
    () => graph?.edges.filter(e => visibleIds.has(e.source) && visibleIds.has(e.target)) ?? [],
    [graph, visibleIds],
  );

  // If the search filters out the hovered/focused page, drop that state so
  // no curves point at chips that are no longer rendered.
  useEffect(() => {
    if (hoverId && !visibleIds.has(hoverId)) setHoverId(null);
    if (focusId && !visibleIds.has(focusId)) setFocusId(null);
  }, [visibleIds, hoverId, focusId]);

  // Undirected adjacency over the visible subgraph: hover/focus highlights
  // pages this page links to AND pages that link to it.
  const neighbors = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const node of visibleNodes) map.set(node.id, new Set());
    for (const edge of visibleEdges) {
      map.get(edge.source)?.add(edge.target);
      map.get(edge.target)?.add(edge.source);
    }
    return map;
  }, [visibleNodes, visibleEdges]);

  const groupIndex = useMemo(() => {
    const map = new Map<string, number>();
    graph?.groups.forEach((g, i) => map.set(g.id, i % GROUP_PALETTE.length));
    return map;
  }, [graph]);

  const paletteFor = (groupId: string) => GROUP_PALETTE[groupIndex.get(groupId) ?? 0];
  const strokeFor = (groupId: string) => {
    const p = paletteFor(groupId);
    return isDark ? p.strokeDark : p.stroke;
  };

  const nodesByGroup = useMemo(() => {
    const map = new Map<string, GraphNode[]>();
    if (!graph) return map;
    for (const group of graph.groups) map.set(group.id, []);
    for (const node of visibleNodes) {
      if (!map.has(node.group)) map.set(node.group, []);
      map.get(node.group)!.push(node);
    }
    for (const list of map.values()) list.sort((a, b) => a.title.localeCompare(b.title));
    return map;
  }, [graph, visibleNodes]);

  const nodeById = useMemo(() => {
    const map = new Map<string, GraphNode>();
    graph?.nodes.forEach(n => map.set(n.id, n));
    return map;
  }, [graph]);

  // Measure chip centers relative to the wrapper and build one curve per
  // connection of the active node. Curves attach to the top/bottom edge of
  // each chip so they read as leaving the pill, not crossing through it.
  useLayoutEffect(() => {
    if (!activeId || !wrapperRef.current) {
      setLines([]);
      return;
    }
    const wrapperRect = wrapperRef.current.getBoundingClientRect();
    const sourceEl = chipRefs.current.get(activeId);
    if (!sourceEl) {
      setLines([]);
      return;
    }
    const anchor = (el: HTMLElement, towardY: number) => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2 - wrapperRect.left;
      const cy = r.top + r.height / 2 - wrapperRect.top;
      const edgeY = towardY > cy ? r.bottom - wrapperRect.top : r.top - wrapperRect.top;
      return { x: cx, y: edgeY, cy };
    };
    const next: CurveLine[] = [];
    for (const targetId of neighbors.get(activeId) ?? []) {
      const targetEl = chipRefs.current.get(targetId);
      if (!targetEl) continue;
      const targetRect = targetEl.getBoundingClientRect();
      const targetCenterY = targetRect.top + targetRect.height / 2 - wrapperRect.top;
      const sourceRect = sourceEl.getBoundingClientRect();
      const sourceCenterY = sourceRect.top + sourceRect.height / 2 - wrapperRect.top;
      const from = anchor(sourceEl, targetCenterY);
      const to = anchor(targetEl, sourceCenterY);
      const dy = to.y - from.y;
      const pull = Math.max(Math.abs(dy) * 0.45, 36);
      const dir = Math.sign(dy || 1);
      const path = `M ${from.x} ${from.y} C ${from.x} ${from.y + dir * pull}, ${to.x} ${to.y - dir * pull}, ${to.x} ${to.y}`;
      next.push({ path, key: `${activeId}->${targetId}` });
    }
    setLines(next);
  }, [activeId, neighbors, graph, measureTick]);

  const setChipRef = useCallback((id: string) => (el: HTMLButtonElement | null) => {
    if (el) chipRefs.current.set(id, el);
    else chipRefs.current.delete(id);
  }, []);

  const handleChipClick = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setFocusId(prev => (prev === id ? null : id));
  };

  const reset = () => {
    setFocusId(null);
    setHoverId(null);
  };

  // Convert [[folder/page]] wikilinks to internal markdown anchors
  // (#folder__page), same scheme WikiView uses, so they render as links.
  const processWikiLinks = (text: string) =>
    text.replace(/\[\[(.*?)\]\]/g, (_match, ref: string) => {
      const target = ref.trim();
      const path = `${target}.md`;
      const label = nodeById.get(path)?.title
        ?? target.split('/').pop()?.replace(/-/g, ' ')
        ?? target;
      return `[${label}](#${target.replace(/\//g, '__')})`;
    });

  if (loading) {
    return (
      <div className="h-full w-full flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-fg-subtle" aria-label="Loading" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="h-full w-full overflow-y-auto">
        <div className="px-4 py-5 sm:px-8 sm:py-8 max-w-4xl mx-auto">
          <h1 className="text-2xl font-semibold text-fg tracking-tight mb-4">Link view</h1>
          <div className="p-3 bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-900/30 rounded-surface text-red-700 dark:text-red-400 text-sm" role="alert">
            {error}
          </div>
        </div>
      </div>
    );
  }

  const activeNode = activeId ? nodeById.get(activeId) : null;
  const activeStroke = activeNode ? strokeFor(activeNode.group) : '#3b82f6';
  const connected = activeId ? neighbors.get(activeId) ?? new Set<string>() : new Set<string>();
  const dimChrome = mode !== 'rest';
  const focusedNode = focusId ? nodeById.get(focusId) : null;
  const parsed = pageContent !== null ? splitFrontmatter(pageContent) : null;
  const isFiltering = query.trim().length > 0;

  return (
    <div className="h-full w-full flex flex-col" onClick={reset}>
      <style>{`@keyframes linkview-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }`}</style>
      <div className="flex-1 flex overflow-hidden">
        <div className="flex-1 min-w-0 h-full overflow-y-auto">
          <div className="px-4 py-5 sm:px-8 sm:py-8 pb-16">
            <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
              <div className="min-w-0">
                <h1 className="text-2xl font-semibold text-fg tracking-tight">Link view</h1>
                <p className="text-sm text-fg-muted mt-1 max-w-2xl">
                  Every page and its wikilinks in one map. Hover a page to see its connections; click to focus and read it.
                </p>
              </div>
              <div className="relative w-full sm:w-72 shrink-0" onClick={(e) => e.stopPropagation()}>
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-fg-subtle pointer-events-none" aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setQuery('');
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="Search page contents…"
                  aria-label="Search page contents"
                  className="focus-ring w-full h-9 pl-8 pr-9 bg-surface border border-line text-sm text-fg rounded-control focus-visible:border-accent placeholder:text-fg-subtle transition-colors"
                />
                {query && (
                  <button
                    onClick={() => {
                      setQuery('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Clear search"
                    className="focus-ring absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-control text-fg-subtle hover:text-fg hover:bg-surface-muted"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {graph && graph.nodes.length === 0 && (
              <div className="px-4 py-10 text-center text-sm text-fg-muted border border-dashed border-line rounded-surface">
                <Network className="w-6 h-6 mx-auto mb-2 text-fg-subtle" aria-hidden="true" />
                <p>No pages yet. Ingest some sources and the link map builds itself.</p>
              </div>
            )}

            {graph && graph.nodes.length > 0 && isFiltering && visibleNodes.length === 0 && (
              <div className="px-4 py-10 text-center text-sm text-fg-muted border border-dashed border-line rounded-surface">
                <Search className="w-6 h-6 mx-auto mb-2 text-fg-subtle" aria-hidden="true" />
                <p>No pages match “{query.trim()}”.</p>
              </div>
            )}

            <div ref={wrapperRef} className="relative space-y-6">
              {graph?.groups.map(group => {
                const groupNodes = nodesByGroup.get(group.id) ?? [];
                if (groupNodes.length === 0) return null;
                const palette = paletteFor(group.id);
                return (
                  <section
                    key={group.id}
                    className="rounded-surface border border-line bg-surface p-4"
                  >
                    <div className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 transition-opacity duration-200 ${dimChrome ? 'opacity-30' : 'opacity-100'}`}>
                      <span className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${palette.dot}`} />
                        <span className={`text-sm font-semibold ${palette.title}`}>{group.name}</span>
                        <span className="text-xs text-fg-subtle tabular-nums">{groupNodes.length}</span>
                      </span>
                      {group.description && (
                        <span className="text-xs text-fg-muted">{group.description}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 mt-3">
                      {groupNodes.map(node => {
                        const isActive = node.id === activeId;
                        const isFocused = node.id === focusId;
                        const isConnected = connected.has(node.id);
                        const highlighted = isActive || isFocused || isConnected;
                        const dimmed = mode !== 'rest' && !highlighted;
                        return (
                          <button
                            key={node.id}
                            ref={setChipRef(node.id)}
                            onMouseEnter={() => setHoverId(node.id)}
                            onMouseLeave={() => setHoverId(null)}
                            onClick={(e) => handleChipClick(e, node.id)}
                            style={highlighted ? { borderColor: activeStroke } : undefined}
                            className={`px-3 py-1.5 rounded-full border text-sm font-medium transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                              isActive || isFocused
                                ? 'bg-blue-50 dark:bg-gray-800 text-gray-900 dark:text-white shadow-sm'
                                : isConnected
                                  ? 'bg-white dark:bg-gray-800/80 text-gray-800 dark:text-gray-100'
                                  : 'bg-gray-50 dark:bg-gray-800/50 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                            } ${dimmed ? (mode === 'focus' ? 'opacity-15' : 'opacity-25') : 'opacity-100'}`}
                          >
                            {node.title}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}

              {lines.length > 0 && (
                <svg className="absolute inset-0 w-full h-full pointer-events-none z-10 overflow-visible" style={{ margin: 0 }}>
                  {lines.map(line => (
                    <path
                      key={line.key}
                      d={line.path}
                      fill="none"
                      stroke={activeStroke}
                      strokeWidth={mode === 'focus' ? 2.5 : 1.5}
                      strokeLinecap="round"
                      opacity={mode === 'focus' ? 0.95 : 0.65}
                      pathLength={1}
                      strokeDasharray={1}
                      style={{ animation: 'linkview-draw 300ms ease-out forwards' }}
                    />
                  ))}
                </svg>
              )}
            </div>
          </div>
        </div>

        {/* Reading panel — docked flex sibling, not an overlay: opening it
            reflows the map to fit the remaining width (curves remeasure via
            the wrapper ResizeObserver). Width/visibility animate via inline
            styles: prod serves CSS through a CDN cache, and a stale
            stylesheet missing a class new to this component previously left
            the panel parked over the whole map. */}
        <aside
          onClick={(e) => e.stopPropagation()}
          aria-hidden={!focusId}
          style={{
            width: focusId ? PANEL_WIDTH : '0px',
            visibility: focusId ? 'visible' : 'hidden',
            borderLeftWidth: focusId ? 1 : 0,
            transition: 'width 300ms ease-in-out, visibility 300ms',
          }}
          className="shrink-0 h-full overflow-hidden bg-surface border-l border-line"
        >
          <div className="h-full flex flex-col" style={{ width: PANEL_WIDTH }}>
            <div className="shrink-0 px-5 h-16 border-b border-line flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {focusedNode && (
                    <span className={`w-2 h-2 rounded-full shrink-0 ${paletteFor(focusedNode.group).dot}`} />
                  )}
                  <h2 className="text-base font-semibold text-fg truncate">
                    {focusedNode?.title ?? ''}
                  </h2>
                </div>
                <p className="text-xs text-fg-subtle truncate mt-0.5">{focusId}</p>
              </div>
              <IconButton label="Close reading panel" tooltipSide="left" onClick={reset} icon={<X className="w-4 h-4" />} />
            </div>
            <div ref={panelBodyRef} className="flex-1 overflow-y-auto px-5 py-5">
              {pageLoading && (
                <div className="flex items-center gap-2 text-sm text-fg-muted" role="status">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading page…</span>
                </div>
              )}
              {pageError && (
                <div className="p-3 bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-900/30 rounded-surface text-red-700 dark:text-red-400 text-sm" role="alert">
                  {pageError}
                </div>
              )}
              {!pageLoading && !pageError && parsed && (
                <>
                  {parsed.fields.length > 0 && (
                    <dl className="grid grid-cols-[minmax(5rem,auto)_1fr] gap-x-4 gap-y-1 mb-6 px-3 py-2.5 rounded-surface border border-line bg-surface-muted/60 text-sm">
                      {parsed.fields.map(([key, value]) => (
                        <React.Fragment key={key}>
                          <dt className="text-fg-muted truncate">{(k => k.charAt(0).toUpperCase() + k.slice(1))(key.replace(/_/g, ' '))}</dt>
                          <dd className="text-fg min-w-0 break-words">{value.replace(/\[\[|\]\]/g, '')}</dd>
                        </React.Fragment>
                      ))}
                    </dl>
                  )}
                  <div className="wiki-doc prose prose-sm prose-slate dark:prose-invert max-w-none break-words">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        // Callsheet roster tables run to five columns and some role
                        // titles are long, so give them the same horizontal-scroll box
                        // as the full wiki view (WikiView.tsx) rather than overflowing
                        // the panel.
                        table: ({ node: _n, ...props }) => (
                          <div className="wiki-table-scroll">
                            <table {...props} />
                          </div>
                        ),
                        // Same staff/freelance badge treatment as WikiView.tsx — ingest
                        // writes these as inline code (`staff (UK)`, `freelance`) since
                        // markdown carries no attribute syntax.
                        code: ({ node: _n, children, ...props }) => {
                          const text = String(children);
                          const badge = /^staff\b/i.test(text)
                            ? 'staff'
                            : /^freelance$/i.test(text)
                            ? 'freelance'
                            : undefined;
                          return <code {...props} data-badge={badge}>{children}</code>;
                        },
                        a: ({ node: _n, ...props }) => {
                          if (props.href?.startsWith('#')) {
                            const pagePath = `${props.href.slice(1).replace(/__/g, '/')}.md`;
                            const exists = nodeById.has(pagePath);
                            return (
                              <a
                                {...props}
                                onClick={(e) => {
                                  e.preventDefault();
                                  if (!exists) return;
                                  // A search filter can hide the target chip;
                                  // clear it so the focused page is visible.
                                  if (!visibleIds.has(pagePath)) setQuery('');
                                  setFocusId(pagePath);
                                }}
                                className={exists
                                  ? 'text-blue-600 dark:text-blue-400 hover:underline cursor-pointer font-medium'
                                  : 'text-gray-400 dark:text-gray-500 cursor-default no-underline'}
                              >
                                {props.children}
                              </a>
                            );
                          }
                          return (
                            <a {...props} className="text-blue-600 dark:text-blue-400 hover:underline" target="_blank" rel="noopener noreferrer" />
                          );
                        },
                      }}
                    >
                      {processWikiLinks(parsed.body)}
                    </ReactMarkdown>
                  </div>
                </>
              )}
            </div>
            {focusedNode && (
              <div className="shrink-0 px-5 py-2.5 border-t border-line flex items-center gap-2 text-xs text-fg-muted">
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {(neighbors.get(focusedNode.id)?.size ?? 0)} {(neighbors.get(focusedNode.id)?.size ?? 0) === 1 ? 'connection' : 'connections'}
                </span>
              </div>
            )}
          </div>
        </aside>
      </div>

      <div className="shrink-0 border-t border-line bg-surface px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-fg-muted tabular-nums">
        <span>
          <span className="font-medium text-fg">
            {isFiltering ? `${visibleNodes.length} of ${graph?.nodes.length ?? 0}` : graph?.nodes.length ?? 0} pages
          </span>
          {' · '}
          <span className="font-medium text-fg">
            {isFiltering ? `${visibleEdges.length} of ${graph?.edges.length ?? 0}` : graph?.edges.length ?? 0} connections
          </span>
          {activeNode && (
            <span className="ml-3" style={{ color: activeStroke }}>
              {activeNode.title} — {connected.size} {connected.size === 1 ? 'link' : 'links'}
            </span>
          )}
        </span>
        <span className="hidden sm:inline">Esc or click the background to reset</span>
      </div>
    </div>
  );
};

export default LinkView;
