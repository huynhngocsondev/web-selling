import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

interface ServiceAlertProps {
  message: string;
  onRetry: () => void;
  retrying?: boolean;
}

export default function ServiceAlert({ message, onRetry, retrying = false }: ServiceAlertProps) {
  const { t } = useTranslation('common');
  return (
    <Alert
      className="-mt-2.5 mb-[18px] grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 border-error-border border-l-4 bg-surface-error px-4 py-3.5 text-ink"
      variant="destructive"
      role="alert"
      aria-live="assertive"
    >
      <span
        className="grid size-8 place-items-center rounded-full bg-surface-error-icon text-error"
        aria-hidden="true"
      >
        <TriangleAlert className="size-[18px]" />
      </span>
      <div>
        <AlertTitle className="mb-1 text-sm font-semibold text-error-strong">
          {t('serviceAlert.title')}
        </AlertTitle>
        <AlertDescription className="text-[13px] leading-relaxed text-error-text">{message}</AlertDescription>
        <Button className="mt-2.5" type="button" variant="outline" onClick={onRetry} disabled={retrying}>
          {retrying ? t('serviceAlert.checking') : t('serviceAlert.retry')}
        </Button>
      </div>
    </Alert>
  );
}
