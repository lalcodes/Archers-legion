import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn, triggerHaptic } from '../../lib/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  haptic?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--sport-accent)] text-[var(--sport-accent-fg)] hover:opacity-95 shadow-sm',
  secondary:
    'bg-[var(--surface-muted)] text-[var(--text)] border border-[var(--border-strong)] hover:bg-[var(--border)]',
  ghost:
    'bg-transparent text-[var(--text)] hover:bg-[var(--surface-muted)]',
  danger:
    'bg-[var(--status-rejected-bg)] text-[var(--status-rejected-fg)] border border-[var(--status-rejected-border)] hover:opacity-90',
};

const sizeClasses: Record<ButtonSize, string> = {
  md: 'min-h-11 px-2 text-[11px] font-semibold sm:px-3 sm:text-xs',
  lg: 'min-h-12 px-4 text-sm font-semibold',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'primary',
      size = 'md',
      haptic = false,
      onClick,
      type = 'button',
      ...props
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        onClick={(e) => {
          if (haptic) triggerHaptic();
          onClick?.(e);
        }}
        className={cn(
    'inline-flex min-h-11 items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition-opacity duration-150 active:opacity-85 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sport-accent)] sm:gap-1.5 sm:text-xs',
          variantClasses[variant],
          sizeClasses[size],
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';
