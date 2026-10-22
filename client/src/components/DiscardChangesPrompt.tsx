import FormMessage from './FormMessage';
import { Button } from './ui/button';

export default function DiscardChangesPrompt({ onContinue, onDiscard }: { onContinue: () => void; onDiscard: () => void }) {
  return (
    <FormMessage
      title="Thay đổi chưa lưu"
      message="Bạn có muốn bỏ nội dung đã nhập và đóng hộp thoại không?"
      action={(
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" autoFocus onClick={onContinue}>Tiếp tục chỉnh sửa</Button>
          <Button type="button" variant="destructive" onClick={onDiscard}>Bỏ thay đổi</Button>
        </div>
      )}
    />
  );
}
