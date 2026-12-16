import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Archive, Check, Eye, EyeOff, History, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Link } from 'react-router';
import {
  archiveAdminCatalogRecord,
  AuthApiError,
  catalogImageSrc,
  discardUnattachedAdminProductImage,
  getAdminShippingGroups,
  saveAdminVariant,
  uploadAdminProductImage,
  type CatalogImage,
  type CatalogVariant,
  type ShippingGroupDto,
} from '../../api';
import DiscardChangesPrompt from '../../components/DiscardChangesPrompt';
import FormMessage from '../../components/FormMessage';
import { useToast } from '../../components/ToastProvider';
import AdminTableActions from '../../components/AdminTableActions';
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
import FormField from '../../components/FormField';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import CatalogLifecycleDialog from './CatalogLifecycleDialog';
import CatalogLifecycleHistoryDialog from './CatalogLifecycleHistoryDialog';
import { isConfiguredColorHex } from '../swatch-color';
import {
  formatVariantAttributes,
  stableVariantAttributeKey,
  variantAttributeLabel,
} from '../variant-attributes';

interface VariantAttributeDraft {
  draftId: string;
  key: string;
  label: string;
  value: string;
  keyLocked: boolean;
  hexDraft?: string;
}

let nextAttributeDraftId = 0;

function newAttributeDraft(): VariantAttributeDraft {
  nextAttributeDraftId += 1;
  return { draftId: `custom-${nextAttributeDraftId}`, key: '', label: '', value: '', keyLocked: false };
}

function suggestedAttributes(): VariantAttributeDraft[] {
  return [
    { draftId: 'suggested-color', key: 'color', label: 'Màu sắc', value: '', keyLocked: true },
    { draftId: 'suggested-material', key: 'material', label: 'Chất liệu', value: '', keyLocked: true },
    { draftId: 'suggested-size', key: 'size', label: 'Kích thước', value: '', keyLocked: true },
  ];
}

export default function VariantEditor({
  productId,
  variants,
  onSaved,
  onDirtyChange,
}: {
  productId: string;
  variants: CatalogVariant[];
  onSaved: () => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const toast = useToast();
  const [sku, setSku] = useState('');
  const [attributes, setAttributes] = useState<VariantAttributeDraft[]>(suggestedAttributes);
  const [price, setPrice] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [shippingGroupId, setShippingGroupId] = useState('');
  const [variantImage, setVariantImage] = useState<CatalogImage | null>(null);
  const [variantImageFile, setVariantImageFile] = useState<File | null>(null);
  const [variantImageError, setVariantImageError] = useState('');
  const [shippingGroups, setShippingGroups] = useState<ShippingGroupDto[]>([]);
  const [shippingGroupsLoading, setShippingGroupsLoading] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [archivedDuplicateSku, setArchivedDuplicateSku] = useState('');
  const [saving, setSaving] = useState(false);
  const [pendingVariantId, setPendingVariantId] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<CatalogVariant | null>(null);
  const [historyTarget, setHistoryTarget] = useState<CatalogVariant | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const sectionHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const initialFormValuesRef = useRef('');

  const initialForm = () => ({
    sku: '',
    attributes: suggestedAttributes(),
    price: '',
    isActive: true,
    shippingGroupId: '',
    image: null as CatalogImage | null,
  });
  const formValues = JSON.stringify({
    sku,
    attributes,
    price,
    isActive,
    shippingGroupId,
    image: variantImage,
  });
  const isDirty = formValues !== initialFormValuesRef.current;

  function savedHex(value: string) {
    return variants.find((v) => v.attributes.color === value.trim() && v.colorHex)?.colorHex ?? '';
  }

  function setHex(draftId: string, hexDraft: string) {
    setAttributes((rows) => rows.map((row) => (row.draftId === draftId ? { ...row, hexDraft } : row)));
  }

  useEffect(() => {
    onDirtyChange(dialogOpen && isDirty);
  }, [dialogOpen, isDirty, onDirtyChange]);

  useEffect(() => {
    let active = true;
    setShippingGroupsLoading(true);
    void getAdminShippingGroups()
      .then((result) => {
        if (active) setShippingGroups(result);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Chưa tải được nhóm vận chuyển.');
      })
      .finally(() => {
        if (active) setShippingGroupsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function resetForm() {
    if (variantImage?.url.startsWith('blob:')) URL.revokeObjectURL(variantImage.url);
    const empty = initialForm();
    setSku(empty.sku);
    setAttributes(empty.attributes);
    setPrice(empty.price);
    setIsActive(empty.isActive);
    setShippingGroupId(empty.shippingGroupId);
    setVariantImage(empty.image);
    setVariantImageFile(null);
    setVariantImageError('');
    initialFormValuesRef.current = JSON.stringify(empty);
    setEditingId('');
    setError('');
    setArchivedDuplicateSku('');
    setConfirmDiscard(false);
  }

  function requestClose() {
    if (saving) return;
    if (isDirty) {
      setConfirmDiscard(true);
      return;
    }
    setDialogOpen(false);
    restoreDialogFocus();
  }

  function closeDiscarded() {
    resetForm();
    setDialogOpen(false);
    restoreDialogFocus();
  }

  function restoreDialogFocus() {
    const trigger = triggerRef.current;
    const fallback = sectionHeadingRef.current;
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        const target = trigger?.isConnected && trigger.getClientRects().length > 0 ? trigger : fallback;
        target?.focus();
      }),
    );
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    const uploadedUrls: string[] = [];
    try {
      const color = attributes.find((row) => row.key === 'color');
      const hex = color?.hexDraft?.trim();
      if (hex && (!color?.value.trim() || !isConfiguredColorHex(hex))) {
        throw new Error('Nhập tên màu và mã HEX có dạng #RRGGBB.');
      }
      let image = variantImage;
      if (variantImageFile) {
        image = {
          ...(await uploadAdminProductImage(variantImageFile)),
          altText: variantImage?.altText ?? '',
        };
        uploadedUrls.push(image.url);
      }
      const colorChange =
        color && hex !== undefined && hex.toUpperCase() !== savedHex(color.value)
          ? { colorHex: hex || null, colorValue: color.value.trim() }
          : undefined;
      const onlyColorChanged =
        editingId &&
        colorChange &&
        !variantImageFile &&
        initialFormValuesRef.current ===
          JSON.stringify({
            sku,
            attributes: attributes.map((attribute) => {
              const row = { ...attribute };
              delete row.hexDraft;
              return row;
            }),
            price,
            isActive,
            shippingGroupId,
            image: variantImage,
          });
      await saveAdminVariant(
        productId,
        onlyColorChanged
          ? colorChange
          : {
              attributeRows: attributes
                .filter((row) => !row.draftId.startsWith('suggested-') || row.value.trim())
                .map(({ key, label, value }) => ({ key, label, value })),
              ...colorChange,
              priceVnd: price,
              isActive,
              shippingGroupId: shippingGroupId || null,
              image,
            },
        editingId || undefined,
      );
      uploadedUrls.length = 0;
      toast.success({
        title: 'Thành công',
        message: editingId ? 'Đã cập nhật biến thể.' : 'Đã thêm biến thể.',
      });
      setNotice(editingId ? 'Đã cập nhật biến thể.' : 'Đã thêm biến thể mới cho sản phẩm này.');
      await onSaved();
      resetForm();
      setDialogOpen(false);
      restoreDialogFocus();
    } catch (reason) {
      const cleanup = await Promise.allSettled(uploadedUrls.map(discardUnattachedAdminProductImage));
      const cleanupFailed = cleanup.some((result) => result.status === 'rejected');
      const apiError = reason instanceof AuthApiError ? reason : null;
      const details =
        apiError?.details && typeof apiError.details === 'object'
          ? (apiError.details as { sku?: unknown })
          : null;
      setArchivedDuplicateSku(
        apiError?.code === 'VARIANT_ATTRIBUTES_ARCHIVED' && typeof details?.sku === 'string'
          ? details.sku
          : '',
      );
      setError(
        `${apiError?.message ?? (reason instanceof Error ? reason.message : 'Chưa lưu được biến thể.')}${cleanupFailed ? ' Chưa dọn được ảnh tải lên; hãy tải lại sản phẩm để kiểm tra ảnh.' : ''}`,
      );
    } finally {
      setSaving(false);
    }
  };

  const changeActive = async (variant: CatalogVariant) => {
    if (pendingVariantId) return;
    setPendingVariantId(variant.id);
    setError('');
    try {
      await saveAdminVariant(productId, { isActive: !variant.isActive }, variant.id);
      toast.success({
        title: 'Thành công',
        message: variant.isActive ? 'Đã tắt biến thể.' : 'Đã bật biến thể.',
      });
      await onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chưa cập nhật được biến thể.');
    } finally {
      setPendingVariantId(null);
    }
  };

  const archiveVariant = async () => {
    if (!archiveTarget || pendingVariantId) return;
    setPendingVariantId(archiveTarget.id);
    setError('');
    try {
      await archiveAdminCatalogRecord('variants', archiveTarget.id);
      toast.success({ title: 'Thành công', message: `Đã lưu trữ SKU ${archiveTarget.sku}.` });
      setNotice(`Đã lưu trữ SKU ${archiveTarget.sku}. Các SKU khác trong sản phẩm không bị lưu trữ.`);
      await onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chưa lưu trữ được SKU. Hãy thử lại.');
      throw reason;
    } finally {
      setPendingVariantId(null);
    }
  };

  const edit = (variant: CatalogVariant, trigger: HTMLButtonElement) => {
    triggerRef.current = trigger;
    const variantAttributes = Object.entries(variant.attributes).map(([key, value], index) => ({
      draftId: `edit-${variant.id}-${index}`,
      key,
      label: variantAttributeLabel(key, variant.attributeLabels),
      value,
      keyLocked: true,
    }));
    initialFormValuesRef.current = JSON.stringify({
      sku: variant.sku,
      attributes: variantAttributes,
      price: variant.priceVnd,
      isActive: variant.isActive,
      shippingGroupId: variant.shippingGroupId ?? '',
      image: variant.image ?? null,
    });
    setEditingId(variant.id);
    setSku(variant.sku);
    setAttributes(variantAttributes);
    setPrice(variant.priceVnd);
    setIsActive(variant.isActive);
    setShippingGroupId(variant.shippingGroupId ?? '');
    setVariantImage(variant.image ?? null);
    setVariantImageFile(null);
    setVariantImageError('');
    setError('');
    setArchivedDuplicateSku('');
    setConfirmDiscard(false);
    setDialogOpen(true);
  };

  function startCreate(trigger: HTMLButtonElement) {
    triggerRef.current = trigger;
    resetForm();
    setDialogOpen(true);
  }

  function selectVariantImage(file: File | undefined) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setVariantImageError('Chọn ảnh JPEG, PNG hoặc WebP có kích thước tối đa 5 MiB.');
      return;
    }
    if (variantImage?.url.startsWith('blob:')) URL.revokeObjectURL(variantImage.url);
    setVariantImage({ url: URL.createObjectURL(file), altText: variantImage?.altText ?? '' });
    setVariantImageFile(file);
    setVariantImageError('');
  }

  return (
    <section className="border border-border bg-surface p-4 sm:p-6" aria-labelledby="variant-editor-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            ref={sectionHeadingRef}
            id="variant-editor-heading"
            tabIndex={-1}
            className="text-xl font-semibold text-ink"
          >
            Biến thể SKU
          </h2>
          <p className="mt-1 text-sm text-secondary-text">Mỗi biến thể có SKU và giá riêng.</p>
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={(event) => startCreate(event.currentTarget)}
          disabled={saving || pendingVariantId !== null}
          className="min-h-11"
        >
          <Plus aria-hidden="true" />
          Thêm SKU
        </Button>
      </div>
      {error && !dialogOpen && (
        <div className="mt-4">
          <FormMessage title="Chưa lưu được biến thể" message={error} />
        </div>
      )}
      {notice && !dialogOpen && (
        <div className="mt-4">
          <FormMessage variant="info" title="Đã cập nhật SKU" message={notice} />
        </div>
      )}
      {variants.length === 0 ? (
        <p className="mt-4 border-y border-line py-4 text-sm text-secondary-text">Chưa có biến thể.</p>
      ) : (
        <>
          <div className="mt-5 hidden overflow-x-auto border-y border-border lg:block">
            <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
              <thead className="bg-surface-muted text-secondary-text">
                <tr>
                  <th scope="col" className="w-[40%] px-4 py-3 font-medium">
                    Biến thể
                  </th>
                  <th scope="col" className="w-[18%] px-4 py-3 font-medium">
                    Giá
                  </th>
                  <th scope="col" className="w-[18%] px-4 py-3 font-medium">
                    Trạng thái
                  </th>
                  <th scope="col" className="w-[24%] px-4 py-3 text-right font-medium">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {variants.map((variant) => (
                  <tr
                    key={variant.id}
                    data-selected={editingId === variant.id || undefined}
                    className="data-[selected=true]:bg-surface-muted"
                  >
                    <td className="px-4 py-4">
                      <span className="block font-medium text-ink">
                        {formatVariantAttributes(variant.attributes, variant.attributeLabels) ||
                          'SKU mặc định'}
                      </span>
                      <span className="mt-1 block text-xs text-secondary-text">SKU: {variant.sku}</span>
                      <span className="mt-1 block text-xs text-secondary-text">
                        Nhóm vận chuyển:{' '}
                        {shippingGroups.find((group) => group.id === variant.shippingGroupId)?.name ??
                          'Chưa chọn nhóm vận chuyển'}
                      </span>
                    </td>
                    <td className="px-4 py-4 font-medium text-ink">
                      {new Intl.NumberFormat('vi-VN').format(BigInt(variant.priceVnd))} ₫
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${variant.isActive ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}
                      >
                        {variant.isActive ? 'Đang hoạt động' : 'Không hoạt động'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <AdminTableActions
                        recordLabel={`SKU ${variant.sku}`}
                        triggerRef={triggerRef}
                        onMenuOpen={(trigger) => {
                          triggerRef.current = trigger;
                        }}
                        disabled={saving || pendingVariantId !== null}
                        primary={
                          <Button
                            type="button"
                            variant={editingId === variant.id ? 'secondary' : 'outline'}
                            aria-pressed={dialogOpen && editingId === variant.id}
                            onClick={(event) => edit(variant, event.currentTarget)}
                            disabled={saving || pendingVariantId !== null}
                          >
                            {dialogOpen && editingId === variant.id ? (
                              <Check aria-hidden="true" />
                            ) : (
                              <Pencil aria-hidden="true" />
                            )}
                            {dialogOpen && editingId === variant.id ? 'Đang sửa' : 'Sửa'}
                          </Button>
                        }
                        menuActions={[
                          {
                            label:
                              pendingVariantId === variant.id
                                ? 'Đang cập nhật…'
                                : variant.isActive
                                  ? 'Tắt hoạt động'
                                  : 'Bật hoạt động',
                            icon: variant.isActive ? <EyeOff /> : <Eye />,
                            disabled: saving || pendingVariantId !== null,
                            onSelect: () => void changeActive(variant),
                          },
                          {
                            label: 'Xem lịch sử',
                            icon: <History />,
                            disabled: saving || pendingVariantId !== null,
                            onSelect: () => setHistoryTarget(variant),
                          },
                          {
                            label: 'Lưu trữ',
                            icon: <Archive />,
                            destructive: true,
                            disabled: saving || pendingVariantId !== null,
                            onSelect: () => setArchiveTarget(variant),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="mt-5 grid gap-3 p-0 lg:hidden">
            {variants.map((variant) => (
              <li
                key={variant.id}
                data-selected={editingId === variant.id || undefined}
                className="list-none border border-line bg-surface p-4 data-[selected=true]:border-forest data-[selected=true]:bg-surface-muted"
              >
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                  <div className="col-span-2">
                    <dt className="text-xs text-secondary-text">Tên biến thể</dt>
                    <dd className="mt-1 break-words text-sm font-medium text-ink">
                      {formatVariantAttributes(variant.attributes, variant.attributeLabels) || 'SKU mặc định'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-secondary-text">SKU</dt>
                    <dd className="mt-1 break-all text-sm text-ink">{variant.sku}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-secondary-text">Giá</dt>
                    <dd className="mt-1 text-sm text-ink">
                      {new Intl.NumberFormat('vi-VN').format(BigInt(variant.priceVnd))} ₫
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-xs text-secondary-text">Nhóm vận chuyển</dt>
                    <dd className="mt-1 text-sm text-ink">
                      {shippingGroups.find((group) => group.id === variant.shippingGroupId)?.name ??
                        'Chưa chọn nhóm vận chuyển'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-secondary-text">Trạng thái</dt>
                    <dd className="mt-1">
                      <span
                        className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${variant.isActive ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}
                      >
                        {variant.isActive ? 'Đang hoạt động' : 'Không hoạt động'}
                      </span>
                    </dd>
                  </div>
                </dl>
                <div className="mt-3 flex justify-end border-t border-line pt-3">
                  <AdminTableActions
                    recordLabel={`SKU ${variant.sku}`}
                    triggerRef={triggerRef}
                    onMenuOpen={(trigger) => {
                      triggerRef.current = trigger;
                    }}
                    disabled={saving || pendingVariantId !== null}
                    primary={
                      <Button
                        type="button"
                        variant={dialogOpen && editingId === variant.id ? 'secondary' : 'outline'}
                        aria-pressed={dialogOpen && editingId === variant.id}
                        onClick={(event) => edit(variant, event.currentTarget)}
                        disabled={saving || pendingVariantId !== null}
                      >
                        {dialogOpen && editingId === variant.id ? (
                          <Check aria-hidden="true" />
                        ) : (
                          <Pencil aria-hidden="true" />
                        )}
                        {dialogOpen && editingId === variant.id ? 'Đang sửa' : 'Sửa'}
                      </Button>
                    }
                    menuActions={[
                      {
                        label:
                          pendingVariantId === variant.id
                            ? 'Đang cập nhật…'
                            : variant.isActive
                              ? 'Tắt hoạt động'
                              : 'Bật hoạt động',
                        icon: variant.isActive ? <EyeOff /> : <Eye />,
                        disabled: saving || pendingVariantId !== null,
                        onSelect: () => void changeActive(variant),
                      },
                      {
                        label: 'Xem lịch sử',
                        icon: <History />,
                        disabled: saving || pendingVariantId !== null,
                        onSelect: () => setHistoryTarget(variant),
                      },
                      {
                        label: 'Lưu trữ',
                        icon: <Archive />,
                        destructive: true,
                        disabled: saving || pendingVariantId !== null,
                        onSelect: () => setArchiveTarget(variant),
                      },
                    ]}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      <Dialog
        open={dialogOpen}
        onOpenChange={(nextOpen) => {
          if (nextOpen) setDialogOpen(true);
          else requestClose();
        }}
      >
        <DialogContent
          className="w-[min(36rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6"
          onEscapeKeyDown={(event) => {
            if (saving) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (saving) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreDialogFocus();
          }}
        >
          <DialogHeader className="relative gap-2 pr-12">
            <DialogTitle>{editingId ? 'Sửa biến thể SKU' : 'Thêm biến thể SKU'}</DialogTitle>
            <DialogDescription>
              Nhập SKU duy nhất, giá, thuộc tính và nhóm vận chuyển phù hợp.
            </DialogDescription>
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
          <form onSubmit={(event) => void submit(event)} className="grid min-w-0 gap-4" aria-busy={saving}>
            {error && (
              <FormMessage
                title="Chưa lưu được biến thể"
                message={error}
                action={
                  archivedDuplicateSku ? (
                    <Button asChild type="button" variant="outline" className="min-h-11">
                      <Link
                        to={`/admin/catalog/products?view=archived&archiveType=sku&q=${encodeURIComponent(archivedDuplicateSku)}`}
                      >
                        Mở SKU đã lưu trữ
                      </Link>
                    </Button>
                  ) : undefined
                }
              />
            )}
            <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
              <FormField id="variant-sku" label="SKU">
                <output
                  id="variant-sku"
                  className="flex min-h-12 items-center border border-input bg-surface-muted px-3 text-sm text-ink"
                >
                  {editingId ? sku : 'Tự tạo khi lưu'}
                </output>
                <p className="text-xs leading-5 text-secondary-text">
                  Mã SKU được ghép từ productCode và số thứ tự riêng của sản phẩm; không dùng productCode làm
                  SKU.
                </p>
              </FormField>
              <FormField id="variant-price" label="Giá (VND)">
                <Input
                  id="variant-price"
                  required
                  inputMode="numeric"
                  pattern="0|[1-9][0-9]*"
                  value={price}
                  disabled={saving}
                  onChange={(event) => setPrice(event.target.value)}
                  aria-describedby="variant-price-help"
                />
                <p id="variant-price-help" className="text-xs leading-5 text-secondary-text">
                  Nhập số nguyên không âm; 0 được chấp nhận.
                </p>
              </FormField>
            </div>
            <FormField id="variant-shipping-group" label="Nhóm vận chuyển">
              <Select
                value={shippingGroupId || '__unassigned__'}
                onValueChange={(value) => setShippingGroupId(value === '__unassigned__' ? '' : value)}
                disabled={saving || shippingGroupsLoading}
              >
                <SelectTrigger id="variant-shipping-group" className="h-12 w-full">
                  <SelectValue placeholder="Chọn nhóm vận chuyển" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__unassigned__">Chưa chọn nhóm vận chuyển</SelectItem>
                  {shippingGroups.map((group) => (
                    <SelectItem key={group.id} value={group.id}>
                      {group.name}
                      {group.isActive ? '' : ' — Đã tắt'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs leading-5 text-secondary-text">
                SKU chưa có nhóm vẫn lưu được nhưng chưa đủ điều kiện tính phí giao hàng.
              </p>
            </FormField>
            <fieldset className="grid min-w-0 gap-3 border-t border-line pt-4">
              <legend className="px-1 text-sm font-semibold text-ink">Ảnh biến thể (không bắt buộc)</legend>
              <p className="text-xs leading-5 text-secondary-text">
                Chỉ thêm ảnh khi SKU có ngoại hình khác. Nếu để trống, trang sản phẩm dùng bộ ảnh chung.
              </p>
              {variantImage && (
                <div className="flex items-center gap-3">
                  <img
                    src={
                      variantImage.url.startsWith('blob:')
                        ? variantImage.url
                        : catalogImageSrc(variantImage.url)
                    }
                    alt=""
                    className="size-24 rounded border border-border object-cover"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving}
                    onClick={() => {
                      if (variantImage.url.startsWith('blob:')) URL.revokeObjectURL(variantImage.url);
                      setVariantImage(null);
                      setVariantImageFile(null);
                    }}
                  >
                    Gỡ ảnh SKU
                  </Button>
                </div>
              )}
              <FormField id="variant-image-file" label={variantImage ? 'Thay ảnh SKU' : 'Chọn ảnh SKU'}>
                <Input
                  id="variant-image-file"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={saving}
                  onChange={(event) => selectVariantImage(event.currentTarget.files?.[0])}
                />
                <p className="text-xs text-secondary-text">
                  JPEG, PNG hoặc WebP; tối đa 5 MiB. Ảnh tải lên khi lưu SKU.
                </p>
              </FormField>
              <FormField id="variant-image-alt" label="Mô tả ảnh SKU">
                <Input
                  id="variant-image-alt"
                  value={variantImage?.altText ?? ''}
                  disabled={saving || !variantImage}
                  onChange={(event) =>
                    setVariantImage((current) =>
                      current ? { ...current, altText: event.target.value } : current,
                    )
                  }
                />
              </FormField>
              {variantImageError && <FormMessage title="Ảnh SKU chưa hợp lệ" message={variantImageError} />}
            </fieldset>
            <fieldset className="grid min-w-0 gap-3 border-t border-line pt-4">
              <legend className="px-1 text-sm font-semibold text-ink">Thuộc tính</legend>
              {attributes.map((attribute, index) => {
                const hex = attribute.hexDraft ?? savedHex(attribute.value);
                const hasHex = isConfiguredColorHex(hex);
                return (
                  <div
                    key={attribute.draftId}
                    className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                  >
                    <FormField id={`variant-attribute-key-${index}`} label="Tên thuộc tính">
                      <Input
                        id={`variant-attribute-key-${index}`}
                        value={attribute.label}
                        disabled={saving}
                        list="variant-attribute-suggestions"
                        onChange={(event) =>
                          setAttributes((current) =>
                            current.map((item, itemIndex) =>
                              itemIndex === index
                                ? {
                                    ...item,
                                    label: event.target.value,
                                    key: item.keyLocked
                                      ? item.key
                                      : stableVariantAttributeKey(event.target.value),
                                  }
                                : item,
                            ),
                          )
                        }
                      />
                    </FormField>
                    <FormField id={`variant-attribute-value-${index}`} label="Giá trị">
                      <Input
                        id={`variant-attribute-value-${index}`}
                        value={attribute.value}
                        disabled={saving}
                        onChange={(event) =>
                          setAttributes((current) =>
                            current.map((item, itemIndex) =>
                              itemIndex === index
                                ? { ...item, value: event.target.value, hexDraft: undefined }
                                : item,
                            ),
                          )
                        }
                      />
                    </FormField>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        setAttributes((current) => current.filter((_, itemIndex) => itemIndex !== index))
                      }
                      disabled={saving}
                      aria-label={`Gỡ thuộc tính ${index + 1}`}
                      title={`Gỡ thuộc tính ${index + 1}`}
                      className="min-h-11 self-end"
                    >
                      <Trash2 aria-hidden="true" />
                      Gỡ
                    </Button>
                    {attribute.key === 'color' && (
                      <div className="grid gap-1 sm:col-span-3">
                        <label htmlFor={`hex-${attribute.draftId}`} className="text-sm font-medium">
                          Mã màu (tùy chọn)
                        </label>
                        <div className="flex items-center gap-2">
                          <label
                            className={`relative flex size-11 shrink-0 items-center justify-center rounded border border-input has-focus-visible:ring-2 has-focus-visible:ring-ring ${hasHex ? '' : 'border-dashed'}`}
                            style={{ backgroundColor: hasHex ? hex : undefined }}
                            title="Chọn màu hiển thị"
                          >
                            {!hasHex && <Plus aria-hidden="true" className="size-4 text-secondary-text" />}
                            <input
                              type="color"
                              aria-label="Chọn màu hiển thị"
                              disabled={saving || !attribute.value.trim()}
                              className="absolute inset-0 size-full cursor-pointer opacity-0"
                              value={hasHex ? hex : '#000000'}
                              onChange={(event) =>
                                setHex(attribute.draftId, event.target.value.toUpperCase())
                              }
                            />
                          </label>
                          <Input
                            id={`hex-${attribute.draftId}`}
                            value={hex}
                            placeholder="#RRGGBB"
                            aria-describedby={`hex-help-${attribute.draftId}`}
                            pattern="#[a-fA-F0-9]{6}"
                            title="Nhập # và 6 chữ số thập lục phân"
                            disabled={saving || !attribute.value.trim()}
                            onChange={(event) => setHex(attribute.draftId, event.target.value)}
                          />
                        </div>
                        <p id={`hex-help-${attribute.draftId}`} className="text-xs text-secondary-text">
                          Nhập tên màu rồi chọn mẫu hoặc nhập HEX. Các SKU cùng tên màu trong sản phẩm dùng
                          chung mẫu. Để trống nếu không muốn chỉ định màu.
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
              <datalist id="variant-attribute-suggestions">
                <option value="Màu sắc" />
                <option value="Chất liệu" />
                <option value="Kích thước" />
              </datalist>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAttributes((current) => [...current, newAttributeDraft()])}
                disabled={saving}
                className="min-h-11 justify-self-start"
              >
                <Plus aria-hidden="true" />
                Thêm thuộc tính
              </Button>
            </fieldset>
            {confirmDiscard && (
              <DiscardChangesPrompt onContinue={() => setConfirmDiscard(false)} onDiscard={closeDiscarded} />
            )}
            <DialogFooter className="border-t border-line pt-4">
              <Button type="button" variant="outline" disabled={saving} onClick={requestClose}>
                Hủy
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Đang lưu…' : editingId ? 'Lưu biến thể' : 'Thêm biến thể'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <CatalogLifecycleDialog
        open={archiveTarget !== null}
        title="Lưu trữ SKU?"
        description={`SKU ${archiveTarget?.sku ?? ''} sẽ bị ẩn khỏi cửa hàng và không thể mua. Trạng thái riêng được giữ; các SKU khác trong sản phẩm không bị lưu trữ.`}
        confirmLabel="Lưu trữ SKU"
        triggerRef={triggerRef}
        fallbackFocusRef={sectionHeadingRef}
        focusReturnLabel={archiveTarget ? `Thao tác khác cho SKU ${archiveTarget.sku}` : undefined}
        onClose={() => setArchiveTarget(null)}
        onConfirm={archiveVariant}
      />
      <CatalogLifecycleHistoryDialog
        open={historyTarget !== null}
        targetType="VARIANT"
        targetId={historyTarget?.id ?? ''}
        label={historyTarget ? `SKU ${historyTarget.sku}` : 'SKU'}
        triggerRef={triggerRef}
        fallbackFocusRef={sectionHeadingRef}
        focusReturnLabel={historyTarget ? `Thao tác khác cho SKU ${historyTarget.sku}` : undefined}
        onClose={() => setHistoryTarget(null)}
      />
    </section>
  );
}
