import { Share2 } from 'lucide-react';
import { Button } from '../components/ui/button';
import { useToast } from '../components/ToastProvider';

export default function ShareButton({ productName }: { productName: string }) {
  const toast = useToast();

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: productName, url });
        toast.success('Đã chia sẻ', `Đã mở tính năng chia sẻ cho “${productName}”.`);
        return;
      }
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard không khả dụng');
      await navigator.clipboard.writeText(url);
      toast.success('Đã sao chép liên kết', `Liên kết của “${productName}” đã được sao chép.`);
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === 'AbortError') return;
      toast.error('Chưa chia sẻ được', 'Trình duyệt chưa cho phép chia sẻ. Hãy sao chép địa chỉ trang này.');
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label={`Chia sẻ sản phẩm ${productName}`}
      title="Chia sẻ sản phẩm"
      onClick={() => void share()}
    >
      <Share2 aria-hidden="true" className="size-5" />
    </Button>
  );
}
