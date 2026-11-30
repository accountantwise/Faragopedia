import React from 'react';
import { cn } from './cn';

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right';

const sides: Record<TooltipSide, string> = {
  top: 'bottom-full left-1/2 -translate-x-1/2 mb-1.5',
  bottom: 'top-full left-1/2 -translate-x-1/2 mt-1.5',
  left: 'right-full top-1/2 -translate-y-1/2 mr-1.5',
  right: 'left-full top-1/2 -translate-y-1/2 ml-1.5',
};

/**
 * CSS-only tooltip: shows on hover and on keyboard focus of the wrapped control.
 * Decorative (aria-hidden); the control must carry its own accessible name.
 * It can be clipped by an overflow-hidden ancestor; pick a `side` that has room.
 */
export const Tooltip: React.FC<{ text: string; side?: TooltipSide; children: React.ReactNode; className?: string }> = ({
  text, side = 'bottom', children, className,
}) => (
  <span className={cn('relative inline-flex group/tt', className)}>
    {children}
    <span
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute z-50 whitespace-nowrap rounded-control px-2 py-1',
        'bg-gray-900 dark:bg-gray-700 text-white text-xs font-medium shadow-sm',
        'opacity-0 transition-opacity delay-300 group-hover/tt:opacity-100 group-has-[:focus-visible]/tt:opacity-100 group-has-[:focus-visible]/tt:delay-0',
        sides[side],
      )}
    >
      {text}
    </span>
  </span>
);
