import React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from './cn';

/**
 * Pop-up list of actions above a mobile Fab (ADR 0013): one rounded panel with
 * 44px rows, instead of a stack of floating pills.
 */
export const ActionMenu: React.FC<{ title?: string; children: React.ReactNode; className?: string }> = ({ title, children, className }) => (
  <div role="menu" aria-label={title} className={cn('mb-3 w-64 max-w-[calc(100vw-2rem)] p-1 rounded-surface border border-line bg-surface-raised shadow-xl', className)}>
    {title && <p className="px-3 pt-2 pb-1 text-xs font-medium text-fg-muted">{title}</p>}
    {children}
  </div>
);

export type ActionTone = 'default' | 'accent' | 'success' | 'danger';
const tones: Record<ActionTone, string> = {
  default: 'text-fg',
  accent: 'text-accent-fg',
  success: 'text-green-700 dark:text-green-400',
  danger: 'text-danger-fg',
};

export const ActionMenuItem: React.FC<{
  icon?: React.ReactNode;
  tone?: ActionTone;
  loading?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ icon, tone = 'default', loading, disabled, onClick, children }) => (
  <button
    type="button"
    role="menuitem"
    onClick={onClick}
    disabled={disabled || loading}
    className={cn(
      'focus-ring w-full h-11 px-3 rounded-control flex items-center gap-3 text-sm font-medium text-left',
      'hover:bg-surface-muted active:bg-surface-muted transition-colors disabled:opacity-50',
      tones[tone],
    )}
  >
    <span className="w-4 h-4 flex items-center justify-center shrink-0" aria-hidden="true">
      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : icon}
    </span>
    {children}
  </button>
);
