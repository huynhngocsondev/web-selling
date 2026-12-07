import { useCallback, useEffect, useState } from 'react';
import { getRefundAttemptStatus, type RefundAttemptStatusDto } from '../api';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';
import { formatVnd } from './admin-financial-utils';

const labels: Record<string, string> = {
  SUBMITTING: 'Đang gửi (cần xác minh)', UNKNOWN: 'Chưa rõ kết quả', PENDING: 'Đang xử lý',
  SUCCEEDED_VERIFIED: 'Đã xác minh hoàn thành', FAILED_CONFIRMED: 'Đã xác minh thất bại',
};
export default function RefundAttemptPanel({ kind, targetId, onBlocked }: {
  kind: 'CASE' | 'RETURN'; targetId: string; onBlocked: (blocked: boolean) => void;
}) {
  const [data, setData] = useState<RefundAttemptStatusDto | null>(null);
  const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const value = await getRefundAttemptStatus(kind, targetId);
      setData(value); onBlocked(value.hasPendingAttempt); setError('');
    } catch (e) {
      onBlocked(true); setError(e instanceof Error ? e.message : 'Chưa tải được lịch sử lần hoàn.');
    } finally { setLoading(false); }
  }, [kind, targetId, onBlocked]);
  useEffect(() => { onBlocked(true); void load(); }, [load, onBlocked]);
  if (!error && data?.attempts.length === 0 && !data.hasPendingAttempt) return null;
  if (loading && !data && !error) return <p role="status" className="text-sm text-secondary-text">Đang kiểm tra khoản hoàn cũ…</p>;

  return <section className="grid gap-3 border border-line bg-surface p-5" aria-label="Lịch sử hoàn qua VNPAY">
    <h2 className="text-lg font-semibold">Lịch sử hoàn qua VNPAY</h2>
    {error && <FormMessage title="Chưa tải được lịch sử" message={error} />}
    {data?.hasPendingAttempt && <FormMessage variant="info" title="Khoản hoàn cũ cần đối soát" message={`Có ${formatVnd(data.pendingAmountVnd)} đang chờ xác minh. Hãy đối soát khoản hoàn cũ với VNPAY trước khi ghi nhận khoản hoàn mới cho đơn này.`} />}
    {loading && <p role="status" className="text-sm text-secondary-text">Đang tải lịch sử…</p>}
    {data?.attempts.map((attempt) => <div key={attempt.id} className="grid gap-1 border-t border-line pt-3 text-sm">
      <p className="break-all">Mã lần hoàn: {attempt.requestId}</p>
      <p>{labels[attempt.status] ?? attempt.status} · {formatVnd(attempt.amountVnd)}</p>
      <p className="text-secondary-text">{new Date(attempt.createdAt).toLocaleString('vi-VN')}{attempt.reserved ? ' · Đang giữ hạn mức' : ''}</p>
    </div>)}
    <Button type="button" variant="outline" disabled={loading} onClick={() => void load()}>Tải lại lịch sử</Button>
  </section>;
}
