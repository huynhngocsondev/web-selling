import { Share2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../components/ui/button';
import { useToast } from '../components/ToastProvider';

export default function ShareButton({ productName }: { productName: string }) {
  const { t } = useTranslation('catalog');
  const toast = useToast();

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: productName, url });
         toast.success(t('detailParts.shareOpenedTitle'), t('detailParts.shareOpened', { name: productName }));
        return;
      }
       if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(url);
       toast.success(t('detailParts.shareCopiedTitle'), t('detailParts.shareCopied', { name: productName }));
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === 'AbortError') return;
       toast.error(t('detailParts.shareErrorTitle'), t('detailParts.shareError'));
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
       aria-label={t('detailParts.shareAria', { name: productName })}
       title={t('detailParts.shareTitle')}
      onClick={() => void share()}
    >
      <Share2 aria-hidden="true" className="size-5" />
    </Button>
  );
}
