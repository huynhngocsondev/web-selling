import { useState, type FormEvent } from 'react';
import { Check, Eye, EyeOff, Pencil, Plus, Trash2 } from 'lucide-react';
import { AuthApiError, saveAdminVariant, type CatalogVariant } from '../../api';
import FormMessage from '../../components/FormMessage';
import { Button } from '../../components/ui/button';

export default function VariantEditor({ productId, variants, onSaved }: { productId: string; variants: CatalogVariant[]; onSaved: () => Promise<void> }) {
  const [sku, setSku] = useState('');
  const [attributes, setAttributes] = useState<Array<{ key: string; value: string }>>([
    { key: 'material', value: '' }, { key: 'color', value: '' }, { key: 'size', value: '' },
  ]);
  const [price, setPrice] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [editingId, setEditingId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [pendingVariantId, setPendingVariantId] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    const attributeMap = Object.fromEntries(attributes.filter((attribute) => attribute.key.trim() && attribute.value.trim()).map((attribute) => [attribute.key.trim(), attribute.value.trim()]));
    try {
      await saveAdminVariant(productId, { sku: sku.trim(), attributes: attributeMap, priceVnd: price, isActive }, editingId || undefined);
      setSku(''); setAttributes([{ key: 'material', value: '' }, { key: 'color', value: '' }, { key: 'size', value: '' }]); setPrice(''); setIsActive(true); setEditingId('');
      setMessage(editingId ? 'Đã cập nhật biến thể.' : 'Đã thêm biến thể.');
      await onSaved();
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

  const edit = (variant: CatalogVariant) => {
    setEditingId(variant.id);
    setSku(variant.sku);
    setAttributes(Object.entries(variant.attributes).map(([key, value]) => ({ key, value })));
    setPrice(variant.priceVnd);
    setIsActive(variant.isActive);
    setError(''); setMessage('');
  };

  return (
    <section className="border border-border bg-surface p-4 sm:p-6" aria-labelledby="variant-editor-heading">
      <h2 id="variant-editor-heading" className="text-xl font-semibold text-ink">Biến thể SKU</h2>
      <p className="mt-1 text-sm text-secondary-text">Mỗi biến thể có SKU và giá riêng.</p>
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
                    <td className="px-4 py-4"><span className="block font-medium text-ink">{Object.values(variant.attributes).join(' · ') || 'Biến thể'}</span><span className="mt-1 block text-xs text-secondary-text">SKU: {variant.sku}</span></td>
                    <td className="px-4 py-4 font-medium text-ink">{new Intl.NumberFormat('vi-VN').format(BigInt(variant.priceVnd))} ₫</td>
                    <td className="px-4 py-4"><span className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${variant.isActive ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}>{variant.isActive ? 'Đang hoạt động' : 'Không hoạt động'}</span></td>
                    <td className="px-4 py-3 text-right"><div role="group" aria-label={`Thao tác SKU ${variant.sku}`} className="flex flex-wrap justify-end gap-2">
                      <Button type="button" size="sm" variant={editingId === variant.id ? 'secondary' : 'outline'} aria-pressed={editingId === variant.id} onClick={() => edit(variant)} disabled={saving || pendingVariantId !== null} className="min-h-11">{editingId === variant.id ? <Check aria-hidden="true" /> : <Pencil aria-hidden="true" />}{editingId === variant.id ? 'Đang sửa' : 'Sửa'}</Button>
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
                  <div><dt className="text-xs text-secondary-text">Trạng thái</dt><dd className="mt-1"><span className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${variant.isActive ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}>{variant.isActive ? 'Đang hoạt động' : 'Không hoạt động'}</span></dd></div>
                </dl>
                <div role="group" aria-label={`Thao tác SKU ${variant.sku}`} className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                   <Button type="button" size="sm" variant={editingId === variant.id ? 'secondary' : 'outline'} aria-pressed={editingId === variant.id} onClick={() => edit(variant)} disabled={saving || pendingVariantId !== null} className="min-h-11">{editingId === variant.id ? <Check aria-hidden="true" /> : <Pencil aria-hidden="true" />}{editingId === variant.id ? 'Đang sửa' : 'Sửa'}</Button>
                   <Button type="button" size="sm" variant="outline" onClick={() => void changeActive(variant)} disabled={saving || pendingVariantId !== null} aria-busy={pendingVariantId === variant.id} className="min-h-11">{variant.isActive ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}{pendingVariantId === variant.id ? 'Đang cập nhật…' : variant.isActive ? 'Tắt' : 'Bật'}</Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      <form onSubmit={(event) => void submit(event)} className="mt-6 grid gap-4 border-t border-line pt-5 sm:grid-cols-2" aria-busy={saving}>
        <div className="sm:col-span-2"><h3 className="text-base font-semibold">{editingId ? 'Sửa biến thể' : 'Thêm biến thể'}</h3></div>
        <div><label htmlFor="variant-sku" className="mb-2 block text-sm font-medium">SKU</label><input id="variant-sku" required value={sku} onChange={(event) => setSku(event.target.value)} className="min-h-12 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /></div>
        <div><label htmlFor="variant-price" className="mb-2 block text-sm font-medium">Giá (VND)</label><input id="variant-price" required inputMode="numeric" pattern="0|[1-9][0-9]*" value={price} onChange={(event) => setPrice(event.target.value)} aria-describedby="variant-price-help" className="min-h-12 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /><p id="variant-price-help" className="mt-1 text-xs text-secondary-text">Nhập số nguyên không âm; 0 được chấp nhận.</p></div>
        {attributes.map((attribute, index) => <div key={index} className="grid gap-3 sm:col-span-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <div><label htmlFor={`variant-attribute-key-${index}`} className="mb-2 block text-sm font-medium">Tên thuộc tính</label><input id={`variant-attribute-key-${index}`} value={attribute.key} onChange={(event) => setAttributes((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, key: event.target.value } : item))} className="min-h-11 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /></div>
          <div><label htmlFor={`variant-attribute-value-${index}`} className="mb-2 block text-sm font-medium">Giá trị</label><input id={`variant-attribute-value-${index}`} value={attribute.value} onChange={(event) => setAttributes((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, value: event.target.value } : item))} className="min-h-11 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /></div>
          <Button type="button" variant="outline" onClick={() => setAttributes((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Gỡ thuộc tính ${index + 1}`} title={`Gỡ thuộc tính ${index + 1}`} className="min-h-11 self-end"><Trash2 aria-hidden="true" />Gỡ</Button>
        </div>)}
        <div className="sm:col-span-2"><Button type="button" variant="outline" onClick={() => setAttributes((current) => [...current, { key: '', value: '' }])} className="min-h-11"><Plus aria-hidden="true" />Thêm thuộc tính</Button></div>
        <div className="flex flex-wrap gap-2 sm:col-span-2"><Button type="submit" disabled={saving} className="min-h-11">{saving ? 'Đang lưu…' : editingId ? 'Lưu biến thể' : 'Thêm biến thể'}</Button>{editingId && <Button type="button" variant="outline" onClick={() => { setEditingId(''); setSku(''); setPrice(''); setIsActive(true); setAttributes([{ key: 'material', value: '' }, { key: 'color', value: '' }, { key: 'size', value: '' }]); }} className="min-h-11">Hủy sửa</Button>}</div>
      </form>
    </section>
  );
}
