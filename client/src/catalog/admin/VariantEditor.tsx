import { useState, type FormEvent } from 'react';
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
    setError(''); setMessage('');
    try {
      await saveAdminVariant(productId, { isActive: !variant.isActive }, variant.id);
      setMessage(variant.isActive ? 'Đã tắt biến thể.' : 'Đã bật biến thể.');
      await onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chưa cập nhật được biến thể.');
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
    <section className="border-t border-border pt-6">
      <h2 className="text-xl font-semibold">Biến thể SKU</h2>
      {error && <div className="mt-4"><FormMessage title="Chưa lưu được biến thể" message={error} /></div>}
      {message && <div className="mt-4"><FormMessage title="Đã cập nhật" message={message} variant="success" /></div>}
      <ul className="mt-4 divide-y divide-border border-y border-border">
        {variants.length === 0 ? <li className="py-4 text-sm text-secondary-text">Chưa có biến thể.</li> : variants.map((variant) => (
          <li key={variant.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div><p className="font-medium">{Object.values(variant.attributes).join(' · ') || variant.sku}</p><p className="mt-1 text-xs text-secondary-text">SKU: {variant.sku} · {new Intl.NumberFormat('vi-VN').format(BigInt(variant.priceVnd))} ₫ · {variant.isActive ? 'Đang hoạt động' : 'Không hoạt động'}</p></div>
            <div className="flex gap-2"><Button type="button" variant="outline" onClick={() => edit(variant)} className="min-h-11">Sửa</Button><Button type="button" variant="outline" onClick={() => void changeActive(variant)} className="min-h-11">{variant.isActive ? 'Tắt biến thể' : 'Bật biến thể'}</Button></div>
          </li>
        ))}
      </ul>
      <form onSubmit={(event) => void submit(event)} className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><h3 className="text-base font-semibold">{editingId ? 'Sửa biến thể' : 'Thêm biến thể'}</h3></div>
        <div><label htmlFor="variant-sku" className="mb-2 block text-sm font-medium">SKU</label><input id="variant-sku" required value={sku} onChange={(event) => setSku(event.target.value)} className="min-h-12 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /></div>
        <div><label htmlFor="variant-price" className="mb-2 block text-sm font-medium">Giá (VND)</label><input id="variant-price" required inputMode="numeric" pattern="0|[1-9][0-9]*" value={price} onChange={(event) => setPrice(event.target.value)} aria-describedby="variant-price-help" className="min-h-12 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /><p id="variant-price-help" className="mt-1 text-xs text-secondary-text">Nhập số nguyên không âm; 0 được chấp nhận.</p></div>
        {attributes.map((attribute, index) => <div key={index} className="grid gap-3 sm:col-span-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <div><label htmlFor={`variant-attribute-key-${index}`} className="mb-2 block text-sm font-medium">Tên thuộc tính</label><input id={`variant-attribute-key-${index}`} value={attribute.key} onChange={(event) => setAttributes((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, key: event.target.value } : item))} className="min-h-11 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /></div>
          <div><label htmlFor={`variant-attribute-value-${index}`} className="mb-2 block text-sm font-medium">Giá trị</label><input id={`variant-attribute-value-${index}`} value={attribute.value} onChange={(event) => setAttributes((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, value: event.target.value } : item))} className="min-h-11 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /></div>
          <Button type="button" variant="outline" onClick={() => setAttributes((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Gỡ thuộc tính ${index + 1}`} className="min-h-11 self-end">Gỡ</Button>
        </div>)}
        <div className="sm:col-span-2"><Button type="button" variant="outline" onClick={() => setAttributes((current) => [...current, { key: '', value: '' }])} className="min-h-11">Thêm thuộc tính</Button></div>
        <div className="flex flex-wrap gap-2 sm:col-span-2"><Button type="submit" disabled={saving} className="min-h-11">{saving ? 'Đang lưu…' : editingId ? 'Lưu biến thể' : 'Thêm biến thể'}</Button>{editingId && <Button type="button" variant="outline" onClick={() => { setEditingId(''); setSku(''); setPrice(''); setIsActive(true); setAttributes([{ key: 'material', value: '' }, { key: 'color', value: '' }, { key: 'size', value: '' }]); }} className="min-h-11">Hủy sửa</Button>}</div>
      </form>
    </section>
  );
}
