import React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from './cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
export type ButtonSize = 'xs' | 'sm' | 'touch' | 'md' | 'lg';

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-white hover:bg-accent-hover',
  secondary: 'bg-surface text-fg border border-line hover:bg-surface-muted',
  ghost: 'text-fg-muted hover:text-fg hover:bg-surface-muted',
  danger: 'bg-danger text-white hover:bg-danger-hover',
  success: 'bg-green-600 text-white hover:bg-green-700', // Save, as before
};

const sizes: Record<ButtonSize, string> = {
  xs: 'h-7 px-1.5 gap-1 text-xs', // tight rows, e.g. three buttons in a narrow sidebar
  sm: 'h-7 px-2.5 gap-1.5 text-xs',
  touch: 'h-9 px-2.5 gap-1.5 text-xs', // sm's width with a thumb-sized height, for phones
  md: 'h-8 px-3 gap-2 text-sm',
  lg: 'h-10 px-4 gap-2 text-sm', // mobile action bars
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner in place of the icon and disables the button. */
  loading?: boolean;
  /** Icon shown before the label (a lucide-react element). */
  icon?: React.ReactNode;
}

/**
 * The one button (ADR 0013). Weight 500, 6px radius, shared focus ring.
 * Use IconButton for icon-only buttons.
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'secondary', size = 'md', loading = false, icon, className, children, disabled, type = 'button', ...rest }, ref) => (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'focus-ring inline-flex items-center justify-center shrink-0 whitespace-nowrap rounded-control font-medium',
        'transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : icon}
      {children}
    </button>
  ),
);
Button.displayName = 'Button';
