import React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from './cn';
import { Tooltip, type TooltipSide } from './Tooltip';

export type IconButtonVariant = 'ghost' | 'secondary' | 'accent' | 'danger' | 'onDark';
export type IconButtonSize = 'sm' | 'md';

const variants: Record<IconButtonVariant, string> = {
  ghost: 'text-fg-muted hover:text-fg hover:bg-surface-muted',
  secondary: 'text-fg-muted bg-surface-muted hover:text-fg hover:bg-line/60',
  accent: 'text-accent-fg bg-accent-soft hover:bg-accent-soft/70',
  danger: 'text-fg-muted hover:text-danger-fg hover:bg-danger/10',
  onDark: 'text-gray-400 hover:text-white hover:bg-gray-700', // the always-dark nav sidebar
};

const sizes: Record<IconButtonSize, string> = {
  sm: 'w-7 h-7',
  md: 'w-8 h-8',
};

export interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'title'> {
  /** Required: becomes the accessible name and the tooltip. */
  label: string;
  /** A lucide-react element, sized w-4 h-4. */
  icon: React.ReactNode;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  loading?: boolean;
  tooltipSide?: TooltipSide;
  /** Set false where a tooltip would be clipped or noisy; the aria-label stays. */
  tooltip?: boolean;
}

/** Square icon-only button. `label` is mandatory, so no icon button ships without a name. */
export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ label, icon, variant = 'ghost', size = 'md', loading = false, tooltipSide = 'bottom', tooltip = true, className, disabled, type = 'button', ...rest }, ref) => {
    const button = (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        className={cn(
          'focus-ring inline-flex items-center justify-center shrink-0 rounded-control transition-colors',
          'disabled:opacity-40 disabled:cursor-not-allowed',
          variants[variant],
          sizes[size],
          className,
        )}
        {...rest}
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : icon}
      </button>
    );
    return tooltip ? <Tooltip text={label} side={tooltipSide}>{button}</Tooltip> : button;
  },
);
IconButton.displayName = 'IconButton';
