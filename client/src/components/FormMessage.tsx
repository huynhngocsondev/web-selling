import type { ReactNode } from 'react';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { cn } from '@/lib/utils';

interface FormMessageProps {
  title: string;
  message: string;
  variant?: 'error' | 'success';
  className?: string;
  action?: ReactNode;
}

export default function FormMessage({ title, message, variant = 'error', className, action }: FormMessageProps) {
  const Icon = variant === 'success' ? CircleCheck : CircleAlert;

  return (
    <Alert
      variant={variant === 'error' ? 'destructive' : 'default'}
      role={variant === 'success' ? 'status' : 'alert'}
      aria-live={variant === 'success' ? 'polite' : 'assertive'}
      className={cn(
        'items-start gap-3 rounded-md border-l-4 px-4 py-3.5 shadow-none',
        variant === 'success'
          ? 'border-line-success bg-surface-success text-success'
          : 'border-error-border bg-surface-error text-error-text',
        className,
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-5" />
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <AlertTitle className={variant === 'success' ? 'font-semibold text-success' : 'font-semibold text-error-strong'}>{title}</AlertTitle>
          <AlertDescription className={variant === 'success' ? 'text-success' : 'text-error-text'}>
            {message}
          </AlertDescription>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </Alert>
  );
}
