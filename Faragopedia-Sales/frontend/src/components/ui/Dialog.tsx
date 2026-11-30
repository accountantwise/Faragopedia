import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { IconButton } from './IconButton';
import { cn } from './cn';

/**
 * Modal dialog on the native <dialog> element (ADR 0013, roadmap 10): the browser
 * provides the focus trap, Esc to close, the backdrop and the top layer, and puts
 * focus back where it was when the dialog closes.
 *
 * Render it only while open (`{show && <Dialog open ...>}`) or pass `open`.
 * Focus goes to the first element marked `data-autofocus`, else the first field in
 * the body. (React's `autoFocus` runs before showModal and would be overridden.)
 */
export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Small icon tile beside the title. */
  icon?: React.ReactNode;
  iconTone?: 'accent' | 'danger' | 'neutral';
  size?: 'sm' | 'md' | 'lg';
  /** Right-hand drawer instead of a centred dialog (Settings). */
  side?: 'center' | 'right';
  footer?: React.ReactNode;
  /** False while a save is running, so Esc / backdrop clicks don't interrupt it. */
  dismissible?: boolean;
  children?: React.ReactNode;
  bodyClassName?: string;
}

const widths = { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-lg' };
const iconTones = {
  accent: 'bg-accent-soft text-accent-fg',
  danger: 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-400',
  neutral: 'bg-surface-muted text-fg-muted',
};

export const Dialog: React.FC<DialogProps> = ({
  open, onClose, title, description, icon, iconTone = 'accent', size = 'md', side = 'center',
  footer, dismissible = true, children, bodyClassName,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      const target =
        el.querySelector<HTMLElement>('[data-autofocus]') ??
        bodyRef.current?.querySelector<HTMLElement>('input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled])');
      target?.focus();
    }
    if (!open && el.open) el.close();
    return () => { if (el.open) el.close(); };
  }, [open]);

  if (!open) return null;

  const right = side === 'right';
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={e => { e.preventDefault(); if (dismissible) onCloseRef.current(); }}
      onClick={e => { if (e.target === ref.current && dismissible) onCloseRef.current(); }}
      className={cn(
        'p-0 text-fg bg-surface-raised border-line shadow-2xl overflow-hidden open:flex flex-col',
        'backdrop:bg-black/40 backdrop:backdrop-blur-[2px]',
        right
          ? 'm-0 ml-auto h-full max-h-full w-[min(22rem,100vw)] max-w-none border-l animate-drawer-in'
          : cn('m-auto w-[calc(100%-2rem)] max-h-[85vh] rounded-surface border animate-dialog-in', widths[size]),
      )}
    >
      <div className={cn('flex items-start gap-3 px-5 shrink-0', right ? 'h-14 items-center border-b border-line' : 'pt-5 pb-3')}>
        {icon && (
          <div className={cn('w-9 h-9 shrink-0 rounded-control flex items-center justify-center', iconTones[iconTone])} aria-hidden="true">
            {icon}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <h2 id={titleId} className="text-base font-semibold text-fg leading-6">{title}</h2>
          {description && <div className="text-sm text-fg-muted mt-1">{description}</div>}
        </div>
        <IconButton label="Close" size="sm" tooltip={false} disabled={!dismissible} onClick={onClose} className="-mr-1.5 -mt-0.5" icon={<X className="w-4 h-4" />} />
      </div>
      <div ref={bodyRef} className={cn('px-5 overflow-y-auto min-h-0 flex-1', right ? 'py-5' : 'pb-5', bodyClassName)}>
        {children}
      </div>
      {footer && (
        <div className="px-5 py-3 border-t border-line bg-surface-muted/40 flex flex-wrap justify-end gap-2 shrink-0">
          {footer}
        </div>
      )}
    </dialog>
  );
};

/** Labelled form field for dialogs. */
export const Field: React.FC<{ label: string; hint?: React.ReactNode; htmlFor?: string; children: React.ReactNode; className?: string }> = ({ label, hint, htmlFor, children, className }) => (
  <div className={cn('space-y-1.5', className)}>
    <label htmlFor={htmlFor} className="block text-sm font-medium text-fg">{label}</label>
    {children}
    {hint && <p className="text-xs text-fg-muted">{hint}</p>}
  </div>
);
