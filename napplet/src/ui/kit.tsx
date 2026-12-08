import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: LucideIcon;
  /** Shown beside the icon from the regular tier up; always the tooltip and accessible name. */
  label: string;
  variant?: 'primary' | 'danger' | 'ghost';
  /** Keep the label visible at every size. */
  wide?: boolean;
  /** Never show the label beside the icon. */
  iconOnly?: boolean;
};

/** A compact button: icon plus a label that collapses to the tooltip in narrow frames. */
export function Button({ icon: Icon, label, variant, wide, iconOnly, className, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={['btn', variant, Icon && !wide && !iconOnly ? 'collapsible' : '', className].filter(Boolean).join(' ')}
      {...props}
    >
      {Icon && <Icon aria-hidden size={14} />}
      {!iconOnly && <span className="label">{label}</span>}
    </button>
  );
}

/** The one-line status strip at the foot of the frame; facts after the first drop out when tiny. */
export function StatusLine({ fields }: { fields: (string | false | undefined)[] }) {
  const shown = fields.filter((f): f is string => !!f);
  return (
    <footer className="status">
      {shown.map((field, i) => (
        <span key={i} className={i === 0 ? 'live' : 'fact'} aria-live={i === 0 ? 'polite' : undefined}>
          {field}
        </span>
      ))}
    </footer>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'warn'; children: ReactNode }) {
  return (
    <p className={`notice ${tone}`} role={tone === 'error' ? 'alert' : undefined}>
      {children}
    </p>
  );
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
