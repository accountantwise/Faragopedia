import React from 'react';
import { cn } from './cn';

export interface FabProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'title'> {
  /** Required: accessible name (and native title for long-press). */
  label: string;
  /** A lucide-react element, sized w-5 h-5. */
  icon: React.ReactNode;
}

/**
 * Round floating action button for the mobile layout (48px).
 * Dark grey in light mode; a lighter grey with a ring in dark mode, so it stays
 * visible on the dark page background. Position it with className (e.g. "fixed bottom-6 left-6").
 */
export const Fab = React.forwardRef<HTMLButtonElement, FabProps>(
  ({ label, icon, className, type = 'button', ...rest }, ref) => (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'focus-ring inline-flex items-center justify-center w-12 h-12 rounded-full shadow-lg transition',
        'bg-gray-900 text-white hover:bg-black',
        'dark:bg-gray-700 dark:hover:bg-gray-600 dark:ring-1 dark:ring-gray-500/60',
        'active:scale-95 z-40',
        className,
      )}
      {...rest}
    >
      {icon}
    </button>
  ),
);
Fab.displayName = 'Fab';
