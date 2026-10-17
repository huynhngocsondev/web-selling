import { CircleAlert, CircleCheck } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { cn } from '@/lib/utils';

interface FormMessageProps {
  title: string;
  message: string;
  variant?: 'error' | 'success';
  className?: string;
}

export default function FormMessage({ title, message, variant = 'error', className }: FormMessageProps) {
  const Icon = variant === 'success' ? CircleCheck : CircleAlert;

  return (
    <Alert
      variant={variant === 'error' ? 'destructive' : 'default'}
      role={variant === 'success' ? 'status' : 'alert'}
      className={cn('border-0 bg-transparent p-0 shadow-none', variant === 'success' && 'text-success', className)}
    >
      <Icon aria-hidden="true" />
      <div>
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription className={variant === 'success' ? 'text-success' : undefined}>
          {message}
        </AlertDescription>
      </div>
    </Alert>
  );
}
