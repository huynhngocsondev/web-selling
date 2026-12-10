import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { AuthApiError, type CatalogCategory } from '../../api';
import FormField from '../../components/FormField';
import FormMessage from '../../components/FormMessage';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';

export type CategoryEditorMode =
  { kind: 'root' } | { kind: 'child'; parent: CatalogCategory } | { kind: 'edit'; category: CatalogCategory };

export interface CategoryEditorInput {
  name: string;
  parentId: string | null;
}

interface CategoryEditorDialogProps {
  mode: CategoryEditorMode;
  categories: CatalogCategory[];
  onSave: (input: CategoryEditorInput, categoryId?: string) => Promise<void>;
  onClose: () => void;
  onRestoreFocus: () => void;
  onConflictRefresh: () => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
}

function initialParentId(mode: CategoryEditorMode): string {
  if (mode.kind === 'child') return mode.parent.id;
  if (mode.kind === 'edit') return mode.category.parentId ?? '';
  return '';
}

export default function CategoryEditorDialog({
  mode,
  categories,
  onSave,
  onClose,
  onRestoreFocus,
  onConflictRefresh,
  onDirtyChange,
}: CategoryEditorDialogProps) {
  const initialName = mode.kind === 'edit' ? mode.category.name : '';
  const initialParent = initialParentId(mode);
  const canEditParent = mode.kind === 'edit' && mode.category.children.length === 0;
  const [name, setName] = useState(initialName);
  const [parentId, setParentId] = useState(initialParent);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const isDirty = name !== initialName || (canEditParent && parentId !== initialParent);
  useEffect(() => {
    onDirtyChange(isDirty);
    return () => onDirtyChange(false);
  }, [isDirty, onDirtyChange]);

  const title =
    mode.kind === 'root' ? 'Tạo danh mục gốc' : mode.kind === 'child' ? 'Thêm danh mục con' : 'Sửa danh mục';
  const submitLabel = mode.kind === 'edit' ? 'Lưu thay đổi' : 'Tạo danh mục';
  const description =
    mode.kind === 'root'
      ? 'Tạo nhóm danh mục ở cấp gốc.'
      : mode.kind === 'child'
        ? `Danh mục con sẽ nằm trong nhóm “${mode.parent.name}”.`
        : `Cập nhật thông tin cho “${mode.category.name}”.`;

  function requestClose() {
    if (saving) return;
    if (isDirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const resolvedParentId =
      mode.kind === 'child'
        ? mode.parent.id
        : mode.kind === 'edit' && canEditParent
          ? parentId || null
          : null;
    setSaving(true);
    setError('');
    try {
      await onSave(
        { name: name.trim(), parentId: resolvedParentId },
        mode.kind === 'edit' ? mode.category.id : undefined,
      );
    } catch (caught) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'Chưa lưu được danh mục.',
      );
      if (caught instanceof AuthApiError && (caught.status === 400 || caught.status === 409))
        await onConflictRefresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent
        aria-labelledby="category-editor-title"
        aria-describedby="category-editor-description"
        overlayClassName="backdrop-blur-sm"
        className="w-[min(34rem,calc(100vw-2rem))] gap-5 overflow-y-auto p-5 sm:p-7"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus();
        }}
      >
        <DialogHeader className="relative gap-2 pr-12">
          <DialogTitle id="category-editor-title" className="text-xl">
            {title}
          </DialogTitle>
          <DialogDescription id="category-editor-description">{description}</DialogDescription>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Đóng hộp thoại"
            title="Đóng"
            disabled={saving}
            onClick={requestClose}
            className="absolute right-0 top-0"
          >
            <X aria-hidden="true" />
          </Button>
        </DialogHeader>

        <form onSubmit={(event) => void submit(event)} aria-busy={saving} className="grid min-w-0 gap-5">
          {error && <FormMessage title="Chưa lưu được danh mục" message={error} />}

          <div className="grid min-w-0 gap-4">
            <FormField id="category-name" label="Tên danh mục">
              <Input
                id="category-name"
                required
                maxLength={200}
                autoComplete="off"
                value={name}
                disabled={saving}
                onChange={(event) => {
                  setName(event.target.value);
                  setError('');
                }}
              />
            </FormField>

            {mode.kind === 'child' && (
              <dl className="grid min-w-0 gap-2">
                <dt className="text-sm font-medium text-ink">Danh mục cha</dt>
                <dd className="m-0 min-h-11 rounded-md border border-line bg-surface-muted px-3.5 py-2.5 text-sm font-medium text-ink">
                  {mode.parent.name}
                </dd>
                <dd className="m-0 text-xs leading-5 text-secondary-text">
                  Danh mục con được gắn với nhóm này.
                </dd>
              </dl>
            )}

            {mode.kind === 'edit' && canEditParent && (
              <FormField id="category-parent" label="Danh mục cha">
                <Select
                  value={parentId || 'root'}
                  onValueChange={(value) => {
                    setParentId(value === 'root' ? '' : value);
                    setError('');
                  }}
                  disabled={saving}
                >
                  <SelectTrigger
                    id="category-parent"
                    className="min-h-11 w-full min-w-0 overflow-hidden"
                    aria-label="Danh mục cha"
                  >
                    <SelectValue className="min-w-0 truncate" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="root">Không có — danh mục gốc</SelectItem>
                    {categories
                      .filter(
                        (category) =>
                          category.parentId === null &&
                          category.id !== mode.category.id &&
                          category.canReceiveChild,
                      )
                      .map((category) => (
                        <SelectItem key={category.id} value={category.id}>
                          {category.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </FormField>
            )}

            {mode.kind === 'edit' && !canEditParent && (
              <div className="grid gap-2">
                <span className="text-sm font-medium text-ink">Vị trí danh mục</span>
                <p className="m-0 rounded-md border border-line bg-surface-muted px-3.5 py-3 text-sm leading-6 text-secondary-text">
                  Danh mục đang có nhánh con nên giữ ở cấp gốc.
                </p>
              </div>
            )}
          </div>

          {confirmDiscard && (
            <FormMessage
              title="Thay đổi chưa lưu"
              message="Bạn có muốn bỏ nội dung đã nhập và đóng hộp thoại không?"
              action={
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" autoFocus onClick={() => setConfirmDiscard(false)}>
                    Tiếp tục chỉnh sửa
                  </Button>
                  <Button type="button" variant="destructive" onClick={onClose}>
                    Bỏ thay đổi
                  </Button>
                </div>
              }
            />
          )}

          <DialogFooter className="border-t border-line pt-4">
            <Button type="button" variant="outline" disabled={saving} onClick={requestClose}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving || !name.trim()}>
              {saving ? 'Đang lưu…' : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
