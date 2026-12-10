import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { AuthApiError, uploadAdminRefundEvidence } from '../api';
import { useToast } from '../components/ToastProvider';
import { Button } from '../components/ui/button';

export interface RefundEvidenceDraft {
  id: string;
  name: string;
  previewUrl: string;
}

export default function AdminRefundEvidencePicker({
  kind,
  targetId,
  value,
  onChange,
  disabled = false,
}: {
  kind: 'CASE' | 'RETURN';
  targetId: string;
  value: RefundEvidenceDraft[];
  onChange: (value: RefundEvidenceDraft[]) => void;
  disabled?: boolean;
}) {
  const toast = useToast();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(
    () => () => {
      for (const item of valueRef.current) URL.revokeObjectURL(item.previewUrl);
    },
    [],
  );

  async function choose(files: FileList | null) {
    const selected = Array.from(files ?? []);
    if (!selected.length) return;
    setError('');
    if (value.length + selected.length > 5) {
      setError('Có thể đính kèm tối đa 5 ảnh cho mỗi lần hoàn.');
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    const invalid = selected.find(
      (file) =>
        !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
        file.size === 0 ||
        file.size > 5 * 1024 * 1024,
    );
    if (invalid) {
      setError('Chọn ảnh JPEG, PNG hoặc WebP, mỗi ảnh tối đa 5 MB.');
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    setUploading(true);
    try {
      const uploaded = await uploadAdminRefundEvidence(kind, targetId, selected);
      const drafts = uploaded.map((item, index) => ({
        id: item.id,
        name: selected[index]?.name ?? `Ảnh ${index + 1}`,
        previewUrl: URL.createObjectURL(selected[index]!),
      }));
      onChange([...value, ...drafts]);
      toast.success({ title: 'Thành công', message: `Đã tải ${drafts.length} ảnh chứng từ lên.` });
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được ảnh. Hãy thử lại.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  function remove(id: string) {
    const removed = value.find((item) => item.id === id);
    if (removed) URL.revokeObjectURL(removed.previewUrl);
    onChange(value.filter((item) => item.id !== id));
    setError('');
    toast.success({ title: 'Thành công', message: 'Đã gỡ ảnh khỏi lần hoàn này.' });
  }

  return (
    <div className="grid gap-2">
      <label htmlFor={`refund-evidence-${kind}-${targetId}`} className="font-medium text-ink">
        Ảnh chứng từ hoàn tiền <span className="text-error">(bắt buộc, 1–5 ảnh)</span>
      </label>
      <p id={`refund-evidence-help-${kind}-${targetId}`} className="text-sm text-secondary-text">
        Tải ảnh biên lai chuyển khoản hoặc phiếu chi/biên nhận tiền mặt. Chỉ lưu thông tin khoản đã hoàn; hệ
        thống không chuyển tiền.
      </p>
      <input
        ref={inputRef}
        id={`refund-evidence-${kind}-${targetId}`}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        disabled={disabled || uploading || value.length >= 5}
        aria-describedby={`refund-evidence-help-${kind}-${targetId}${error ? ` refund-evidence-error-${kind}-${targetId}` : ''}`}
        onChange={(event) => void choose(event.currentTarget.files)}
        className="block min-h-11 w-full rounded-sm border border-line bg-surface px-3 py-2 text-sm text-ink file:mr-3 file:min-h-8 file:rounded-sm file:border-0 file:bg-surface-muted file:px-3 file:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      />
      <p className="text-xs text-secondary-text">
        JPEG, PNG hoặc WebP · tối đa 5 MB mỗi ảnh · còn {5 - value.length} ảnh.
      </p>
      {uploading && (
        <p role="status" className="text-sm text-secondary-text">
          Đang tải ảnh lên…
        </p>
      )}
      {error && (
        <p id={`refund-evidence-error-${kind}-${targetId}`} role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {value.map((item) => (
            <li key={item.id} className="w-24">
              <div className="relative size-24 overflow-hidden border border-line bg-surface">
                <img
                  src={item.previewUrl}
                  alt={`Xem trước: ${item.name}`}
                  className="size-full object-contain"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="absolute right-0 top-0 size-11 rounded-none border-0 bg-transparent p-0 text-ink shadow-none hover:border-0 hover:bg-transparent active:bg-transparent"
                  disabled={disabled || uploading}
                  aria-label={`Gỡ ảnh ${item.name}`}
                  title="Gỡ ảnh"
                  onClick={() => remove(item.id)}
                >
                  <X aria-hidden="true" className="size-4" />
                </Button>
              </div>
              <p className="mt-1 truncate text-xs text-secondary-text" title={item.name}>
                {item.name}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
