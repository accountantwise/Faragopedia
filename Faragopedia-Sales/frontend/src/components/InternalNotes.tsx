import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Check, AlertCircle, StickyNote } from 'lucide-react';
import { API_BASE } from '../config';
import { Button, Textarea } from './ui';

// The people-written "Internal Notes" section at the end of every page (backend
// agent/internal_notes.py). Imports and the AI never overwrite it. It is split out of
// the page markdown here and edited in place: click to type, then Save, or just click
// away and it saves itself.

const SECTION_RE = /^##[ \t]+Internal Notes[ \t]*\n([\s\S]*?)(?=^#{1,2}[ \t]|(?![\s\S]))/im;

/** The page body without its notes section, and the notes text ('' when none). */
export function splitInternalNotes(body: string): { body: string; notes: string } {
  const m = body.match(SECTION_RE);
  if (!m) return { body, notes: '' };
  return { body: body.replace(SECTION_RE, '').trimEnd() + '\n', notes: m[1].trim() };
}

type Status = 'idle' | 'saving' | 'saved' | 'error';

interface Props {
  pagePath: string;
  notes: string;
  /** Called with the page's new full content after a save. */
  onSaved: (pagePath: string, content: string) => void;
}

export default function InternalNotes({ pagePath, notes, onSaved }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(notes);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // The page being edited when editing started: a click on another page blurs the
  // box first, and that save must still go to this page.
  const editingPath = useRef(pagePath);

  // A different page, or fresh content from the 5s poll, while not editing.
  useEffect(() => {
    if (!editing) setDraft(notes);
  }, [notes, editing]);

  useEffect(() => {
    setEditing(false);
    setStatus('idle');
    setError('');
  }, [pagePath]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!editing || !el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, 96)}px`;
  }, [draft, editing]);

  const startEditing = () => {
    editingPath.current = pagePath;
    setDraft(notes);
    setError('');
    setStatus('idle');
    setEditing(true);
  };

  const save = async () => {
    const path = editingPath.current;
    if (draft.trim() === notes.trim()) { setEditing(false); return; }
    setStatus('saving');
    try {
      const res = await fetch(`${API_BASE}/pages/${encodeURI(path)}/notes`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: draft }),
      });
      if (!res.ok) {
        const detail = res.status === 413 ? 'These notes are too long to save.' : 'Could not save the notes.';
        throw new Error(detail);
      }
      const data = await res.json();
      onSaved(path, data.content);
      setEditing(false);
      setStatus('saved');
      setTimeout(() => setStatus(s => (s === 'saved' ? 'idle' : s)), 2000);
    } catch (e) {
      // Keep the box open with the text so nothing typed is lost.
      setStatus('error');
      setError(e instanceof Error ? e.message : 'Could not save the notes.');
      setEditing(true);
    }
  };

  const cancel = () => {
    setDraft(notes);
    setEditing(false);
    setStatus('idle');
    setError('');
  };

  // Buttons take the click before the textarea's blur would save on its own.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();

  return (
    <section aria-labelledby="internal-notes-heading" className="internal-notes">
      <h2 id="internal-notes-heading"><StickyNote className="wiki-h2-icon" aria-hidden="true" />Internal notes</h2>
      <div className="not-prose">
        {editing ? (
          <div>
            <Textarea
              ref={textareaRef}
              aria-label="Internal notes"
              autoFocus
              onFocus={e => { const len = e.currentTarget.value.length; e.currentTarget.setSelectionRange(len, len); }}
              value={draft}
              onChange={e => setDraft(e.target.value)}
              onBlur={() => { if (status !== 'saving') save(); }}
              onKeyDown={e => {
                if (e.key === 'Escape') { e.preventDefault(); cancel(); }
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); }
              }}
              placeholder="Write a note for the team…"
              className="w-full text-sm"
              disabled={status === 'saving'}
            />
            <div className="flex items-center gap-2 mt-2">
              <Button size="sm" variant="primary" loading={status === 'saving'} onMouseDown={keepFocus} onClick={save}>
                Save
              </Button>
              <Button size="sm" variant="ghost" disabled={status === 'saving'} onMouseDown={keepFocus} onClick={cancel}>
                Cancel
              </Button>
              <span className="text-xs text-fg-subtle">Saves when you click away · Esc to cancel</span>
            </div>
            {status === 'error' && (
              <p role="alert" className="mt-2 text-xs text-danger flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" /> {error} Your text is still here; try again.
              </p>
            )}
          </div>
        ) : (
          // A div with button behaviour, so the box can grow to any height of text.
          <div
            role="button"
            tabIndex={0}
            onClick={startEditing}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); startEditing(); } }}
            className="focus-ring w-full text-left rounded-surface border border-dashed border-line hover:border-accent/50 hover:bg-surface-muted/60 px-4 py-3 transition-colors cursor-text"
            aria-label={notes ? 'Edit internal notes' : 'Add internal notes'}
          >
            {notes ? (
              // Shown exactly as typed: line breaks kept, no markdown surprises.
              <p className="text-sm text-fg whitespace-pre-wrap break-words leading-relaxed">{notes}</p>
            ) : (
              <span className="text-sm text-fg-subtle">Click to add notes for the team. Imports and the AI never change this section.</span>
            )}
          </div>
        )}
        <div className="h-5 mt-1 text-xs text-fg-subtle flex items-center gap-1" aria-live="polite">
          {status === 'saving' && <><Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> Saving…</>}
          {status === 'saved' && <><Check className="w-3 h-3 text-green-600" aria-hidden="true" /> Saved</>}
        </div>
      </div>
    </section>
  );
}
