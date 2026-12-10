import { useTranslation } from 'react-i18next';
import FormMessage from './FormMessage';
import { Button } from './ui/button';

export default function DiscardChangesPrompt({
  onContinue,
  onDiscard,
}: {
  onContinue: () => void;
  onDiscard: () => void;
}) {
  const { t } = useTranslation('common');
  return (
    <FormMessage
      title={t('discard.title')}
      message={t('discard.message')}
      action={
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" autoFocus onClick={onContinue}>
            {t('discard.continueEditing')}
          </Button>
          <Button type="button" variant="destructive" onClick={onDiscard}>
            {t('discard.discard')}
          </Button>
        </div>
      }
    />
  );
}
