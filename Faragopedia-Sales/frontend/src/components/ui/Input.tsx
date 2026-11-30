import React from 'react';
import { cn } from './cn';

const field =
  'focus-ring h-8 w-full rounded-control border border-line bg-surface px-2.5 text-sm text-fg ' +
  'placeholder:text-fg-subtle transition-colors focus-visible:border-accent ' +
  'disabled:opacity-50 disabled:cursor-not-allowed';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...rest }, ref) => <input ref={ref} className={cn(field, className)} {...rest} />,
);
Input.displayName = 'Input';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...rest }, ref) => <textarea ref={ref} className={cn(field, 'h-auto py-2 resize-none leading-relaxed', className)} {...rest} />,
);
Textarea.displayName = 'Textarea';

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...rest }, ref) => (
    <select ref={ref} className={cn(field, 'pr-8', className)} {...rest}>{children}</select>
  ),
);
Select.displayName = 'Select';

export const Checkbox = React.forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>>(
  ({ className, ...rest }, ref) => (
    <input ref={ref} type="checkbox" className={cn('focus-ring w-4 h-4 rounded accent-accent cursor-pointer', className)} {...rest} />
  ),
);
Checkbox.displayName = 'Checkbox';
