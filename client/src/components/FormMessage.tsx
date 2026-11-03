import type { ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { cn } from '@/lib/utils';

interface FormMessageProps {
  title: string;
  message: string;
  variant?: 'error' | 'success' | 'info';
  className?: string;
  action?: ReactNode;
}

export default function FormMessage({ title, message, variant = 'error', className, action }: FormMessageProps) {
  const Icon = variant === 'success' ? CircleCheck : variant === 'info' ? Info : CircleAlert;
  const successful = variant === 'success';
  const informative = variant === 'info';

  return (
    <Alert
      variant={variant === 'error' ? 'destructive' : 'default'}
      role={variant === 'error' ? 'alert' : 'status'}
      aria-live={variant === 'error' ? 'assertive' : 'polite'}
      className={cn(
        'items-start gap-3 rounded-md border-l-4 px-4 py-3.5 shadow-none',
        successful
          ? 'border-line-success bg-surface-success text-success'
          : informative
            ? 'border-line bg-surface-muted text-ink'
            : 'border-error-border bg-surface-error text-error-text',
        className,
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-5" />
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <AlertTitle className={successful ? 'font-semibold text-success' : informative ? 'font-semibold text-ink' : 'font-semibold text-error-strong'}>{title}</AlertTitle>
          <AlertDescription className={successful ? 'text-success' : informative ? 'text-secondary-text' : 'text-error-text'}>
            {message}
          </AlertDescription>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </Alert>
  );
}
