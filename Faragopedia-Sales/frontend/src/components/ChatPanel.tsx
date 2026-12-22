import React, { useState, useRef, useEffect } from 'react';
import { MessageSquare, Send, Sparkles, Copy, Check, X, ArrowLeft } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { API_BASE } from '../config';
import { IconButton, cn } from './ui';

interface Props {
  className?: string;
  onLinkClick?: (path: string) => void;
  showHeader?: boolean;
  /** Shows a close control in the header (the side panel on wiki pages). */
  onClose?: () => void;
  /** 'back' on phones, where the panel covers the page; 'close' otherwise. */
  closeStyle?: 'close' | 'back';
}

type Message = { id: number; role: 'user' | 'assistant'; content: string; error?: boolean };

// Starter questions for an empty chat. Tapping one sends it.
const EXAMPLES = [
  'Which photographers have we worked with most?',
  'Which clients have we worked with this year?',
  'Who was on the crew for our latest production?',
];

const ChatPanel: React.FC<Props> = ({ className = '', onLinkClick, showHeader = true, onClose, closeStyle = 'close' }) => {
  const [chatQuery, setChatQuery] = useState('');
  const [chatHistory, setChatHistory] = useState<Message[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory, chatLoading]);

  // Grow the message box with its content, up to ~6 lines.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [chatQuery]);

  const send = async (text: string) => {
    const userMessage = text.trim();
    if (!userMessage || chatLoading) return;
    setChatQuery('');
    setChatHistory(prev => [...prev, { id: Date.now(), role: 'user', content: userMessage }]);
    setChatLoading(true);
    try {
      const response = await fetch(`${API_BASE}/chat?query=${encodeURIComponent(userMessage)}`, { method: 'POST' });
      if (!response.ok) throw new Error(response.status === 503 ? 'unavailable' : 'failed');
      const data = await response.json();
      setChatHistory(prev => [...prev, { id: Date.now(), role: 'assistant', content: data.response }]);
    } catch (err) {
      const content = err instanceof Error && err.message === 'unavailable'
        ? 'The AI assistant is unavailable right now. Please try again later, and tell your Faragopedia admin if it keeps happening.'
        : 'Sorry, something went wrong answering that. Please try again.';
      setChatHistory(prev => [...prev, { id: Date.now(), role: 'assistant', content, error: true }]);
    } finally {
      setChatLoading(false);
      inputRef.current?.focus();
    }
  };

  const copy = async (msg: Message) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(id => (id === msg.id ? null : id)), 1500);
    } catch { /* clipboard unavailable (e.g. insecure context): nothing to do */ }
  };

  const processChatLinks = (text: string) => {
    return text.replace(/\[\[(.*?)\]\]/g, (match, p1) => {
      const [rawPath, rawAlias] = p1.split('|');
      // The LLM is inconsistent about including the .md extension in the
      // wikilink itself — strip it here so the anchor never doubles it up.
      const path = rawPath.trim().replace(/\.md$/i, '');
      const alias = rawAlias?.trim();
      const slug = path.toLowerCase().replace(/\s+/g, '-');
      if (path.includes('/')) {
        const label = alias || path.split('/').pop()?.replace(/-/g, ' ');
        return `[${label}](#${path.replace(/\//g, '__')})`;
      }
      return `[${alias || path}](#${slug})`;
    });
  };

  return (
    <div className={`flex flex-col bg-surface h-full ${className}`}>
      {showHeader && (
        <div className="border-b border-line px-3 h-14 bg-surface/85 backdrop-blur-sm z-10 flex items-center gap-2 shrink-0">
          {onClose && closeStyle === 'back' && (
            <IconButton label="Back to page" tooltip={false} onClick={onClose} icon={<ArrowLeft className="w-4 h-4" />} />
          )}
          <h2 className="flex-1 text-sm font-semibold text-fg flex items-center gap-2 pl-1">
            <Sparkles className="w-4 h-4 text-accent-fg" aria-hidden="true" /> AI assistant
          </h2>
          {onClose && closeStyle === 'close' && (
            <IconButton label="Close chat" tooltipSide="left" onClick={onClose} icon={<X className="w-4 h-4" />} />
          )}
        </div>
      )}

      <div className="flex-grow overflow-y-auto px-4 py-5 space-y-5" aria-live="polite">
        {chatHistory.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-2">
            <div className="w-11 h-11 rounded-surface bg-accent-soft flex items-center justify-center mb-3">
              <MessageSquare className="w-5 h-5 text-accent-fg" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-fg">Ask anything about your knowledge base</p>
            <p className="text-sm text-fg-muted mt-1 max-w-xs">Answers come from your knowledge base, with links to the pages they used.</p>
            <div className="mt-5 flex flex-col gap-1.5 w-full max-w-xs">
              {EXAMPLES.map(q => (
                <button
                  key={q}
                  onClick={() => send(q)}
                  className="focus-ring text-left text-sm text-fg px-3 py-2 rounded-control border border-line hover:bg-surface-muted hover:border-fg-subtle/50 transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          chatHistory.map((msg) => (
            msg.role === 'user' ? (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[85%] px-3.5 py-2 rounded-2xl rounded-br-md bg-accent text-white">
                  <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{msg.content}</p>
                </div>
              </div>
            ) : (
              <div key={msg.id} className="group flex gap-2.5">
                <div className={cn(
                  'w-7 h-7 shrink-0 rounded-full flex items-center justify-center',
                  msg.error ? 'bg-red-50 dark:bg-red-900/30' : 'bg-accent-soft',
                )} aria-hidden="true">
                  <Sparkles className={cn('w-3.5 h-3.5', msg.error ? 'text-danger-fg' : 'text-accent-fg')} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className={cn(
                    'prose prose-sm prose-slate dark:prose-invert max-w-none break-words',
                    'prose-p:my-2 prose-ul:my-2 prose-ol:my-2 prose-li:my-0.5 prose-headings:mt-4 prose-headings:mb-2',
                    msg.error && 'text-danger-fg',
                  )}>
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        // Keep single line breaks inside a paragraph (the old panel applied
                        // pre-wrap to the whole answer, which also turned the newlines
                        // between blocks into big blank gaps).
                        p: ({ node, ...props }) => <p {...props} className="whitespace-pre-wrap" />,
                        a: ({ node, ...props }) => {
                          const isInternal = props.href?.startsWith('#');
                          if (isInternal) {
                            return (
                              <a
                                {...props}
                                onClick={(e) => {
                                  e.preventDefault();
                                  if (onLinkClick) {
                                    const ref = props.href?.slice(1);
                                    const pagePath = ref?.replace('__', '/') + '.md';
                                    onLinkClick(pagePath);
                                  }
                                }}
                                className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer no-underline"
                              >
                                {props.children}
                              </a>
                            );
                          }
                          return (
                            <a {...props} className="text-blue-600 dark:text-blue-400 hover:underline" target="_blank" rel="noopener noreferrer" />
                          );
                        }
                      }}
                    >
                      {processChatLinks(msg.content)}
                    </ReactMarkdown>
                  </div>
                  {!msg.error && (
                    <div className="mt-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <IconButton
                        label={copiedId === msg.id ? 'Copied' : 'Copy answer'}
                        size="sm"
                        tooltipSide="right"
                        onClick={() => copy(msg)}
                        icon={copiedId === msg.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      />
                    </div>
                  )}
                </div>
              </div>
            )
          ))
        )}
        {chatLoading && (
          <div className="flex gap-2.5 items-center" role="status">
            <div className="w-7 h-7 shrink-0 rounded-full bg-accent-soft flex items-center justify-center" aria-hidden="true">
              <Sparkles className="w-3.5 h-3.5 text-accent-fg" />
            </div>
            <span className="flex items-center gap-1" aria-hidden="true">
              <span className="w-1.5 h-1.5 rounded-full bg-fg-subtle animate-bounce [animation-delay:-0.3s]" />
              <span className="w-1.5 h-1.5 rounded-full bg-fg-subtle animate-bounce [animation-delay:-0.15s]" />
              <span className="w-1.5 h-1.5 rounded-full bg-fg-subtle animate-bounce" />
            </span>
            <span className="text-sm text-fg-muted">Searching the knowledge base…</span>
          </div>
        )}
        <div ref={chatBottomRef} />
      </div>

      <div className="p-3 border-t border-line shrink-0">
        <div className="flex items-end gap-2 rounded-surface border border-line bg-surface px-3 py-2 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20 transition">
          <textarea
            ref={inputRef}
            rows={1}
            value={chatQuery}
            onChange={(e) => setChatQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(chatQuery);
              }
            }}
            placeholder="Ask a question…"
            aria-label="Ask the AI assistant"
            disabled={chatLoading}
            className="flex-1 resize-none bg-transparent text-sm leading-6 text-fg placeholder:text-fg-subtle outline-none max-h-40 py-0.5 disabled:opacity-60"
          />
          <button
            onClick={() => send(chatQuery)}
            disabled={chatLoading || !chatQuery.trim()}
            aria-label="Send"
            className="focus-ring shrink-0 w-8 h-8 rounded-control bg-accent text-white flex items-center justify-center hover:bg-accent-hover transition-colors disabled:bg-surface-muted disabled:text-fg-subtle disabled:cursor-not-allowed"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
        <p className="hidden sm:block mt-1.5 px-1 text-xs text-fg-subtle">Enter to send · Shift+Enter for a new line</p>
      </div>
    </div>
  );
};

export default ChatPanel;
