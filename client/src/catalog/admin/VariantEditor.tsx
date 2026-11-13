import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, Eye, EyeOff, Pencil, Plus, Trash2, X } from 'lucide-react';
import { AuthApiError, getAdminShippingGroups, saveAdminVariant, type CatalogVariant, type ShippingGroupDto } from '../../api';
import DiscardChangesPrompt from '../../components/DiscardChangesPrompt';
import FormMessage from '../../components/FormMessage';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import FormField from '../../components/FormField';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';

export default function VariantEditor({ productId, variants, onSaved, onDirtyChange }: { productId: string; variants: CatalogVariant[]; onSaved: () => Promise<void>; onDirtyChange: (dirty: boolean) => void }) {
  const [sku, setSku] = useState('');
  const [attributes, setAttributes] = useState<Array<{ key: string; value: string }>>([
    { key: 'material', value: '' }, { key: 'color', value: '' }, { key: 'size', value: '' },
  ]);
  const [price, setPrice] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [shippingGroupId, setShippingGroupId] = useState('');
  const [shippingGroups, setShippingGroups] = useState<ShippingGroupDto[]>([]);
  const [shippingGroupsLoading, setShippingGroupsLoading] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [pendingVariantId, setPendingVariantId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const sectionHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const initialFormValuesRef = useRef('');

  const initialForm = () => ({ sku: '', attributes: [{ key: 'material', value: '' }, { key: 'color', value: '' }, { key: 'size', value: '' }], price: '', isActive: true, shippingGroupId: '' });
  const formValues = JSON.stringify({ sku, attributes, price, isActive, shippingGroupId });
  const isDirty = formValues !== initialFormValuesRef.current;

  useEffect(() => { onDirtyChange(dialogOpen && isDirty); }, [dialogOpen, isDirty, onDirtyChange]);

  useEffect(() => {
    let active = true;
    setShippingGroupsLoading(true);
    void getAdminShippingGroups().then((result) => {
      if (active) setShippingGroups(result);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Chưa tải được nhóm vận chuyển.');
    }).finally(() => { if (active) setShippingGroupsLoading(false); });
    return () => { active = false; };
  }, []);

  function resetForm() {
    const empty = initialForm();
    setSku(empty.sku); setAttributes(empty.attributes); setPrice(empty.price); setIsActive(empty.isActive); setShippingGroupId(empty.shippingGroupId);
    initialFormValuesRef.current = JSON.stringify(empty);
    setEditingId(''); setError(''); setConfirmDiscard(false);
  }

  function requestClose() {
    if (saving) return;
    if (isDirty) { setConfirmDiscard(true); return; }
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
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      const target = trigger?.isConnected && trigger.getClientRects().length > 0 ? trigger : fallback;
      target?.focus();
    }));
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    setMessage('');
    const attributeMap = Object.fromEntries(attributes.filter((attribute) => attribute.key.trim() && attribute.value.trim()).map((attribute) => [attribute.key.trim(), attribute.value.trim()]));
    try {
      await saveAdminVariant(productId, { sku: sku.trim(), attributes: attributeMap, priceVnd: price, isActive, shippingGroupId: shippingGroupId || null }, editingId || undefined);
      setMessage(editingId ? 'Đã cập nhật biến thể.' : 'Đã thêm biến thể.');
      await onSaved();
      resetForm();
      setDialogOpen(false);
      restoreDialogFocus();
    } catch (reason) {
      setError(reason instanceof AuthApiError && reason.status === 409 ? 'SKU đã được sử dụng. Kiểm tra SKU rồi thử lại.' : reason instanceof Error ? reason.message : 'Chưa lưu được biến thể.');
    } finally {
      setSaving(false);
    }
  };

  const changeActive = async (variant: CatalogVariant) => {
    if (pendingVariantId) return;
    setPendingVariantId(variant.id);
    setError(''); setMessage('');
    try {
      await saveAdminVariant(productId, { isActive: !variant.isActive }, variant.id);
      setMessage(variant.isActive ? 'Đã tắt biến thể.' : 'Đã bật biến thể.');
      await onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chưa cập nhật được biến thể.');
    } finally {
      setPendingVariantId(null);
    }
  };

  const edit = (variant: CatalogVariant, trigger: HTMLButtonElement) => {
    triggerRef.current = trigger;
    const variantAttributes = Object.entries(variant.attributes).map(([key, value]) => ({ key, value }));
    initialFormValuesRef.current = JSON.stringify({ sku: variant.sku, attributes: variantAttributes, price: variant.priceVnd, isActive: variant.isActive, shippingGroupId: variant.shippingGroupId ?? '' });
    setEditingId(variant.id);
    setSku(variant.sku);
    setAttributes(variantAttributes);
    setPrice(variant.priceVnd);
    setIsActive(variant.isActive);
    setShippingGroupId(variant.shippingGroupId ?? '');
    setError(''); setMessage('');
    setConfirmDiscard(false);
    setDialogOpen(true);
  };

  function startCreate(trigger: HTMLButtonElement) {
    triggerRef.current = trigger;
    resetForm();
    setMessage('');
    setDialogOpen(true);
  }

  return (
    <section className="border border-border bg-surface p-4 sm:p-6" aria-labelledby="variant-editor-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 ref={sectionHeadingRef} id="variant-editor-heading" tabIndex={-1} className="text-xl font-semibold text-ink">Biến thể SKU</h2><p className="mt-1 text-sm text-secondary-text">Mỗi biến thể có SKU và giá riêng.</p></div>
        <Button type="button" variant="secondary" onClick={(event) => startCreate(event.currentTarget)} disabled={saving || pendingVariantId !== null} className="min-h-11"><Plus aria-hidden="true" />Thêm SKU</Button>
      </div>
      {error && <div className="mt-4"><FormMessage title="Chưa lưu được biến thể" message={error} /></div>}
      {message && <div className="mt-4"><FormMessage title="Đã cập nhật" message={message} variant="success" /></div>}
      {variants.length === 0 ? (
        <p className="mt-4 border-y border-line py-4 text-sm text-secondary-text">Chưa có biến thể.</p>
      ) : (
        <>
          <div className="mt-5 hidden overflow-x-auto border-y border-border lg:block">
            <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
              <thead className="bg-surface-muted text-secondary-text"><tr><th scope="col" className="w-[40%] px-4 py-3 font-medium">Biến thể</th><th scope="col" className="w-[18%] px-4 py-3 font-medium">Giá</th><th scope="col" className="w-[18%] px-4 py-3 font-medium">Trạng thái</th><th scope="col" className="w-[24%] px-4 py-3 text-right font-medium">Thao tác</th></tr></thead>
              <tbody className="divide-y divide-border">
                {variants.map((variant) => (
                  <tr key={variant.id} data-selected={editingId === variant.id || undefined} className="data-[selected=true]:bg-surface-muted">
                    <td className="px-4 py-4"><span className="block font-medium text-ink">{Object.values(variant.attributes).join(' · ') || 'Biến thể'}</span><span className="mt-1 block text-xs text-secondary-text">SKU: {variant.sku}</span><span className="mt-1 block text-xs text-secondary-text">Nhóm vận chuyển: {shippingGroups.find((group) => group.id === variant.shippingGroupId)?.name ?? 'Chưa chọn nhóm vận chuyển'}</span></td>
                    <td className="px-4 py-4 font-medium text-ink">{new Intl.NumberFormat('vi-VN').format(BigInt(variant.priceVnd))} ₫</td>
                    <td className="px-4 py-4"><span className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${variant.isActive ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}>{variant.isActive ? 'Đang hoạt động' : 'Không hoạt động'}</span></td>
                    <td className="px-4 py-3 text-right"><div role="group" aria-label={`Thao tác SKU ${variant.sku}`} className="flex flex-wrap justify-end gap-2">
                      <Button type="button" size="sm" variant={editingId === variant.id ? 'secondary' : 'outline'} aria-pressed={dialogOpen && editingId === variant.id} onClick={(event) => edit(variant, event.currentTarget)} disabled={saving || pendingVariantId !== null} className="min-h-11">{dialogOpen && editingId === variant.id ? <Check aria-hidden="true" /> : <Pencil aria-hidden="true" />}{dialogOpen && editingId === variant.id ? 'Đang sửa' : 'Sửa'}</Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => void changeActive(variant)} disabled={saving || pendingVariantId !== null} aria-busy={pendingVariantId === variant.id} className="min-h-11">{variant.isActive ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}{pendingVariantId === variant.id ? 'Đang cập nhật…' : variant.isActive ? 'Tắt' : 'Bật'}</Button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="mt-5 grid gap-3 p-0 lg:hidden">
            {variants.map((variant) => (
              <li key={variant.id} data-selected={editingId === variant.id || undefined} className="list-none border border-line bg-surface p-4 data-[selected=true]:border-forest data-[selected=true]:bg-surface-muted">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                  <div className="col-span-2"><dt className="text-xs text-secondary-text">Tên biến thể</dt><dd className="mt-1 break-words text-sm font-medium text-ink">{Object.values(variant.attributes).join(' · ') || 'Biến thể'}</dd></div>
                  <div><dt className="text-xs text-secondary-text">SKU</dt><dd className="mt-1 break-all text-sm text-ink">{variant.sku}</dd></div>
                  <div><dt className="text-xs text-secondary-text">Giá</dt><dd className="mt-1 text-sm text-ink">{new Intl.NumberFormat('vi-VN').format(BigInt(variant.priceVnd))} ₫</dd></div>
                  <div className="col-span-2"><dt className="text-xs text-secondary-text">Nhóm vận chuyển</dt><dd className="mt-1 text-sm text-ink">{shippingGroups.find((group) => group.id === variant.shippingGroupId)?.name ?? 'Chưa chọn nhóm vận chuyển'}</dd></div>
                  <div><dt className="text-xs text-secondary-text">Trạng thái</dt><dd className="mt-1"><span className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${variant.isActive ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}>{variant.isActive ? 'Đang hoạt động' : 'Không hoạt động'}</span></dd></div>
                </dl>
                <div role="group" aria-label={`Thao tác SKU ${variant.sku}`} className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                    <Button type="button" size="sm" variant={dialogOpen && editingId === variant.id ? 'secondary' : 'outline'} aria-pressed={dialogOpen && editingId === variant.id} onClick={(event) => edit(variant, event.currentTarget)} disabled={saving || pendingVariantId !== null} className="min-h-11">{dialogOpen && editingId === variant.id ? <Check aria-hidden="true" /> : <Pencil aria-hidden="true" />}{dialogOpen && editingId === variant.id ? 'Đang sửa' : 'Sửa'}</Button>
                   <Button type="button" size="sm" variant="outline" onClick={() => void changeActive(variant)} disabled={saving || pendingVariantId !== null} aria-busy={pendingVariantId === variant.id} className="min-h-11">{variant.isActive ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}{pendingVariantId === variant.id ? 'Đang cập nhật…' : variant.isActive ? 'Tắt' : 'Bật'}</Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      <Dialog open={dialogOpen} onOpenChange={(nextOpen) => { if (nextOpen) setDialogOpen(true); else requestClose(); }}>
        <DialogContent className="w-[min(36rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6" onEscapeKeyDown={(event) => { if (saving) event.preventDefault(); }} onInteractOutside={(event) => { if (saving) event.preventDefault(); }} onCloseAutoFocus={(event) => { event.preventDefault(); restoreDialogFocus(); }}>
          <DialogHeader className="relative gap-2 pr-12">
            <DialogTitle>{editingId ? 'Sửa biến thể SKU' : 'Thêm biến thể SKU'}</DialogTitle>
              <DialogDescription>Nhập SKU duy nhất, giá, thuộc tính và nhóm vận chuyển phù hợp.</DialogDescription>
            <Button type="button" variant="outline" size="icon" aria-label="Đóng hộp thoại" title="Đóng" disabled={saving} onClick={requestClose} className="absolute right-0 top-0"><X aria-hidden="true" /></Button>
          </DialogHeader>
          <form onSubmit={(event) => void submit(event)} className="grid min-w-0 gap-4" aria-busy={saving}>
            {error && <FormMessage title="Chưa lưu được biến thể" message={error} />}
            <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
              <FormField id="variant-sku" label="SKU"><Input id="variant-sku" required value={sku} disabled={saving} onChange={(event) => setSku(event.target.value)} /></FormField>
              <FormField id="variant-price" label="Giá (VND)"><Input id="variant-price" required inputMode="numeric" pattern="0|[1-9][0-9]*" value={price} disabled={saving} onChange={(event) => setPrice(event.target.value)} aria-describedby="variant-price-help" /><p id="variant-price-help" className="text-xs leading-5 text-secondary-text">Nhập số nguyên không âm; 0 được chấp nhận.</p></FormField>
            </div>
            <FormField id="variant-shipping-group" label="Nhóm vận chuyển">
              <Select value={shippingGroupId || '__unassigned__'} onValueChange={(value) => setShippingGroupId(value === '__unassigned__' ? '' : value)} disabled={saving || shippingGroupsLoading}>
                <SelectTrigger id="variant-shipping-group" className="h-12 w-full"><SelectValue placeholder="Chọn nhóm vận chuyển" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__unassigned__">Chưa chọn nhóm vận chuyển</SelectItem>
                  {shippingGroups.map((group) => <SelectItem key={group.id} value={group.id}>{group.name}{group.isActive ? '' : ' — Đã tắt'}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-xs leading-5 text-secondary-text">SKU chưa có nhóm vẫn lưu được nhưng chưa đủ điều kiện tính phí giao hàng.</p>
            </FormField>
            <fieldset className="grid min-w-0 gap-3 border-t border-line pt-4">
              <legend className="px-1 text-sm font-semibold text-ink">Thuộc tính</legend>
              {attributes.map((attribute, index) => <div key={index} className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                <FormField id={`variant-attribute-key-${index}`} label="Tên thuộc tính"><Input id={`variant-attribute-key-${index}`} value={attribute.key} disabled={saving} onChange={(event) => setAttributes((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, key: event.target.value } : item))} /></FormField>
                <FormField id={`variant-attribute-value-${index}`} label="Giá trị"><Input id={`variant-attribute-value-${index}`} value={attribute.value} disabled={saving} onChange={(event) => setAttributes((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, value: event.target.value } : item))} /></FormField>
                <Button type="button" variant="outline" onClick={() => setAttributes((current) => current.filter((_, itemIndex) => itemIndex !== index))} disabled={saving || attributes.length === 1} aria-label={`Gỡ thuộc tính ${index + 1}`} title={`Gỡ thuộc tính ${index + 1}`} className="min-h-11 self-end"><Trash2 aria-hidden="true" />Gỡ</Button>
              </div>)}
              <Button type="button" variant="outline" onClick={() => setAttributes((current) => [...current, { key: '', value: '' }])} disabled={saving} className="min-h-11 justify-self-start"><Plus aria-hidden="true" />Thêm thuộc tính</Button>
            </fieldset>
            {confirmDiscard && <DiscardChangesPrompt onContinue={() => setConfirmDiscard(false)} onDiscard={closeDiscarded} />}
            <DialogFooter className="border-t border-line pt-4">
              <Button type="button" variant="outline" disabled={saving} onClick={requestClose}>Hủy</Button>
              <Button type="submit" disabled={saving}>{saving ? 'Đang lưu…' : editingId ? 'Lưu biến thể' : 'Thêm biến thể'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
