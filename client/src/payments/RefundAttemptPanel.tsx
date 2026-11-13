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
      setData(value); onBlocked(BigInt(value.pendingAmountVnd) > 0n); setError('');
    } catch (e) {
      onBlocked(true); setError(e instanceof Error ? e.message : 'Chưa tải được lịch sử lần hoàn.');
    } finally { setLoading(false); }
  }, [kind, targetId, onBlocked]);
  useEffect(() => { onBlocked(true); void load(); }, [load, onBlocked]);
  return <section className="grid gap-3 border border-line bg-surface p-5" aria-label="Lịch sử lần hoàn VNPAY">
    <h2 className="text-lg font-semibold">Lịch sử lần hoàn VNPAY</h2>
    {error && <FormMessage title="Chưa tải được lịch sử" message={error} />}
    {data && <FormMessage variant="info" title="VNPAY Sandbox chỉ dùng để thanh toán" message="Hãy thực hiện hoàn tiền bên ngoài hệ thống. Sau khi xác nhận giao dịch thành công, ghi nhận mã giao dịch và bằng chứng ở phần hoàn tiền thủ công." />}
    {data && BigInt(data.pendingAmountVnd) > 0n && <FormMessage variant="info" title="Khoản hoàn cũ đang giữ hạn mức" message={`${formatVnd(data.pendingAmountVnd)} thuộc lần hoàn chưa rõ kết quả. Không thể ghi nhận hoàn thủ công trùng khoản này cho đến khi kết quả lần cũ được xác minh. Giữ lại mã lần hoàn để đối soát với VNPAY.`} />}
    {loading && <p role="status" className="text-sm text-secondary-text">Đang tải lịch sử…</p>}
    {data?.attempts.map((attempt) => <div key={attempt.id} className="grid gap-1 border-t border-line pt-3 text-sm">
      <p className="break-all">Mã lần hoàn: {attempt.requestId}</p>
      <p>{labels[attempt.status] ?? attempt.status} · {formatVnd(attempt.amountVnd)}</p>
      <p className="text-secondary-text">{new Date(attempt.createdAt).toLocaleString('vi-VN')}{attempt.reserved ? ' · Đang giữ hạn mức' : ''}</p>
    </div>)}
    {data?.attempts.length === 0 && <p className="text-sm text-secondary-text">Chưa có lần hoàn tự động trong lịch sử.</p>}
    <Button type="button" variant="outline" disabled={loading} onClick={() => void load()}>Tải lại lịch sử</Button>
  </section>;
}
