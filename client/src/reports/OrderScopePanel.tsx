import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { classifyOrderReportScope, getOrderReportScope } from '../api';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';

export default function OrderScopePanel({ orderId }: { orderId: string }) {
  const [record, setRecord] = useState<Awaited<ReturnType<typeof getOrderReportScope>> | null>(null);
  const [reason, setReason] = useState('');
  const [evidenceReference, setEvidenceReference] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const key = useRef<string | null>(null);
  useEffect(() => {
    let current = true;
    void getOrderReportScope(orderId).then((result) => { if (current) setRecord(result); })
      .catch(() => { if (current) setRecord(null); });
    return () => { current = false; };
  }, [orderId]);
  if (!record) return null;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reason.trim() || !evidenceReference.trim() || saving) return;
    setSaving(true); setError('');
    key.current ??= `scope:${crypto.randomUUID()}`;
    try {
      await classifyOrderReportScope({
        orderId, scope: 'REAL', reason, evidenceReference, idempotencyKey: key.current, expectedVersion: 0,
      });
      const fresh = await getOrderReportScope(orderId);
      setRecord(fresh); key.current = null;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Chưa xác nhận được nguồn giao dịch.');
    } finally { setSaving(false); }
  }
  return <section aria-labelledby="order-scope-heading" className="border border-line bg-surface p-4 sm:p-6">
    <h2 id="order-scope-heading" className="text-lg font-semibold text-ink">Nguồn số liệu báo cáo</h2>
    <p className="mt-2 text-sm text-secondary-text">Chỉ xác nhận giao dịch thật khi có căn cứ. Thao tác này không đổi đơn, khoản thanh toán hoặc tình trạng hàng.</p>
    <p className="mt-3 text-sm text-ink">Trạng thái: <strong>{record.scope === 'REAL' ? 'Đã xác nhận giao dịch thật' : 'Chưa phân loại'}</strong></p>
    {record.reason && <p className="mt-2 text-sm text-secondary-text">Căn cứ: {record.reason}{record.evidenceReference ? ` (${record.evidenceReference})` : ''}</p>}
    {error && <FormMessage title="Chưa xác nhận được" message={error} className="mt-3" />}
    {record.scope === 'UNCLASSIFIED' && !record.fixed && <form onSubmit={(event) => void submit(event)} className="mt-4 grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm text-ink">Lý do<Input required maxLength={1000} value={reason} disabled={saving}
        onChange={(event) => { setReason(event.target.value); key.current = null; }} /></label>
      <label className="grid gap-1 text-sm text-ink">Tham chiếu nguồn chứng từ<Input required maxLength={1000}
        value={evidenceReference} disabled={saving} onChange={(event) => { setEvidenceReference(event.target.value); key.current = null; }} /></label>
      <div className="flex items-end sm:col-span-2"><Button type="submit" disabled={saving || !reason.trim() || !evidenceReference.trim()}>
        {saving ? 'Đang ghi…' : 'Xác nhận giao dịch thật'}</Button></div>
    </form>}
    <Link to="/admin/reports/business" className="mt-3 inline-flex min-h-11 items-center text-sm text-forest underline underline-offset-4">Xem báo cáo kinh doanh</Link>
  </section>;
}
