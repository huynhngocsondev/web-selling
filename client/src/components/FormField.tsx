import type { ReactNode } from 'react';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

interface FormFieldProps {
  id: string;
  label: string;
  error?: string;
  className?: string;
  children: ReactNode;
}

export default function FormField({ id, label, error, className, children }: FormFieldProps) {
  const errorId = `${id}-error`;

  return (
    <div className={cn('grid min-w-0 content-start gap-2', className)}>
      <Label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </Label>
      {children}
      {error && (
        <p className="text-sm leading-5 text-destructive" id={errorId}>
          {error}
        </p>
      )}
    </div>
  );
}
