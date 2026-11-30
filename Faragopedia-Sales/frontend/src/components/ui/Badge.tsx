import React from 'react';
import { cn } from './cn';

export type BadgeTone = 'neutral' | 'accent' | 'solid' | 'success' | 'warning' | 'danger';

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-surface-muted text-fg-muted border border-line',
  accent: 'bg-accent-soft text-accent-fg',
  solid: 'bg-accent text-white', // counts, e.g. unread per section
  success: 'bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400',
  warning: 'bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400',
  danger: 'bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400',
};

/**
 * Small sentence-case label: entity types, statuses, tags, counts (ADR 0013).
 * Replaces the 10px uppercase bold chips.
 */
export const Badge: React.FC<{ tone?: BadgeTone; className?: string; children: React.ReactNode; title?: string }> = ({
  tone = 'neutral', className, children, title,
}) => (
  <span
    title={title}
    className={cn(
      'inline-flex items-center gap-1 shrink-0 rounded-control px-1.5 h-5 text-xs font-medium leading-none tabular-nums whitespace-nowrap',
      tones[tone],
      className,
    )}
  >
    {children}
  </span>
);
