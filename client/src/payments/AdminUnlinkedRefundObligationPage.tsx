import { useEffect, useState } from 'react';
import { PackageCheck } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { AuthApiError, getAdminUnlinkedRefundObligation, type AdminUnlinkedRefundObligationDto } from '../api';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import RefundWorkflowSteps from './RefundWorkflowSteps';

const money = (value: string | null) => value !== null && /^\d+$/.test(value)
  ? `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`
  : 'Chưa có dữ liệu';

export default function AdminUnlinkedRefundObligationPage() {
  const { obligationId = '' } = useParams();
  const [record, setRecord] = useState<AdminUnlinkedRefundObligationDto | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setRecord(null);
    void getAdminUnlinkedRefundObligation(obligationId).then((value) => {
      if (active) setRecord(value);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được nghĩa vụ hoàn.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [obligationId, retry]);

  return <div className="grid gap-6">
    <SectionHeading icon={<PackageCheck className="size-4" />} title="Nghĩa vụ hoàn thiếu liên kết" titleId="admin-unlinked-obligation-heading" description="Hồ sơ lịch sử được giữ riêng vì không tìm thấy yêu cầu trả hàng đã liên kết." level="h1" />
    <Link to="/admin/refunds" className="min-h-11 w-fit text-forest underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Quay lại danh sách trả hàng và hoàn tiền</Link>
    {loading && <LoadingStatus>Đang tải nghĩa vụ hoàn…</LoadingStatus>}
    {error && <FormMessage title="Chưa tải được nghĩa vụ hoàn" message={error} action={<Button type="button" variant="outline" onClick={() => setRetry((value) => value + 1)}>Tải lại</Button>} />}
    {record && <>
      {record.demoOnly && <FormMessage title="Dữ liệu mô phỏng — không dùng tiền thật" message="Không có khoản tiền thật được nhận hoặc chuyển." variant="info" />}
      <RefundWorkflowSteps steps={[
        { title: 'Xét duyệt', state: record.workflowStages[0]?.state ?? 'missing' },
        { title: 'Nhận và kiểm tra', state: record.workflowStages[1]?.state ?? 'missing' },
        { title: 'Xác nhận nghĩa vụ', state: record.workflowStages[2]?.state ?? 'missing' },
        { title: 'Ghi nhận hoàn tiền', state: record.workflowStages[3]?.state ?? 'missing' },
      ]} />
      <section className="grid gap-4 border border-line bg-surface p-5 sm:p-6" aria-labelledby="orphan-obligation-info">
        <h2 id="orphan-obligation-info" className="text-lg font-semibold text-ink">Thông tin lưu trữ</h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-secondary-text">Mã nghĩa vụ</dt><dd className="mt-1 break-all font-medium text-ink">{record.id}</dd></div>
          <div><dt className="text-secondary-text">Mã yêu cầu được tham chiếu</dt><dd className="mt-1 break-all text-ink">{record.requestId}</dd></div>
          <div><dt className="text-secondary-text">Khách hàng</dt><dd className="mt-1 text-ink">{record.customerName || 'Chưa có dữ liệu'}</dd></div>
          <div><dt className="text-secondary-text">Đơn hàng</dt><dd className="mt-1">{record.order ? <Link to={`/admin/orders/${encodeURIComponent(record.order.id)}?q=${encodeURIComponent(record.order.orderCode)}`} className="text-forest underline underline-offset-4">{record.order.orderCode}</Link> : 'Chưa có dữ liệu'}</dd></div>
          <div><dt className="text-secondary-text">Trạng thái nghĩa vụ</dt><dd className="mt-1 text-ink">{record.status}</dd></div>
          <div><dt className="text-secondary-text">Ngày tạo</dt><dd className="mt-1 text-ink">{record.createdAt ? new Date(record.createdAt).toLocaleString('vi-VN') : 'Chưa có dữ liệu'}</dd></div>
          <div><dt className="text-secondary-text">Cần hoàn</dt><dd className="mt-1 whitespace-nowrap tabular-nums text-ink">{money(record.targetAmountVnd)}</dd></div>
          <div><dt className="text-secondary-text">Đã hoàn</dt><dd className="mt-1 whitespace-nowrap tabular-nums text-ink">{money(record.amountRefundedVnd)}</dd></div>
        </dl>
        <p role="status" className="m-0 border border-line bg-surface-muted p-3 text-sm leading-6 text-ink">Không có thao tác thay đổi nào trên hồ sơ thiếu liên kết. Không được gắn tự động theo mã đơn hoặc số tiền.</p>
      </section>
    </>}
  </div>;
}
