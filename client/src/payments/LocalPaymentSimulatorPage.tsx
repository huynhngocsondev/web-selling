import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ReceiptText } from 'lucide-react';
import { Link, useParams } from 'react-router';
import {
  AuthApiError,
  createLocalPaymentSimulatorAction,
  getCustomerOrder,
  retryCustomerPaymentAttempt,
  type LocalPaymentSimulatorScenario,
  type OrderSnapshot,
} from '../api';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { useToast } from '../components/ToastProvider';
import { Button } from '../components/ui/button';

const scenarios: Array<{ id: LocalPaymentSimulatorScenario; label: string; helper: string }> = [
  { id: 'SUCCESS', label: 'Xác nhận mô phỏng', helper: 'Ghi một khoản nhận mẫu theo thời điểm lần thử.' },
  { id: 'FAILURE', label: 'Mô phỏng thất bại', helper: 'Ghi nhận lần thử thất bại dứt điểm.' },
  { id: 'PENDING', label: 'Để ở trạng thái chờ', helper: 'Giữ lần thử ở trạng thái đang chờ xác minh.' },
  { id: 'TIMEOUT_UNKNOWN', label: 'Mô phỏng chưa rõ kết quả', helper: 'Không bắt đầu lần thu mới; chỉ tra lại lần thử này.' },
  { id: 'DELAYED_CALLBACK', label: 'Gửi kết quả trễ', helper: 'Gửi callback mẫu với thời điểm nhận tách biệt.' },
  { id: 'DUPLICATE_CALLBACK', label: 'Gửi lại callback', helper: 'Kiểm tra hệ thống bỏ qua sự kiện đã nhận.' },
  { id: 'LATE_RECEIPT', label: 'Mô phỏng tiền về muộn', helper: 'Kiểm tra khoản nhận tại hạn thanh toán cần đối soát.' },
  { id: 'QUERY', label: 'Kiểm tra lần thử hiện tại', helper: 'Chỉ tra lại lần thử hiện có, không tạo lần mới.' },
];

function actionResultText(status: string): string {
  switch (status) {
    case 'SUCCEEDED_VERIFIED': return 'Sự kiện mô phỏng đã được xử lý. Tải lại đơn để xem trạng thái do máy chủ lưu.';
    case 'FAILED_CONFIRMED': return 'Lần thử mô phỏng thất bại dứt điểm. Chưa có tiền thật được chuyển.';
    case 'PENDING': return 'Lần thử mô phỏng đang chờ xác minh.';
    case 'UNKNOWN': return 'Kết quả mô phỏng chưa rõ. Dùng kiểm tra lần thử hiện tại; không tạo lần thu mới.';
    case 'RECONCILIATION_REQUIRED': return 'Khoản nhận mô phỏng cần đối soát; đơn không được tự xác nhận hoặc mở lại.';
    case 'UNPAID': return 'Chưa thanh toán.';
    case 'FAILED': return 'Thanh toán thất bại.';
    case 'CANCELLED': return 'Đã hủy.';
    case 'EXPIRED': return 'Đã hết hạn thanh toán.';
    case 'READY_TO_SUBMIT': return 'Chưa bắt đầu lần thử.';
    case 'SUBMITTING': return 'Đang gửi yêu cầu mô phỏng.';
    default: return 'Đã ghi nhận kết quả thử nghiệm. Kiểm tra chi tiết đơn để biết trạng thái xác nhận.';
  }
}

function notifySimulatorResult(toast: ReturnType<typeof useToast>, status: string, message: string) {
  if (status === 'SUCCEEDED_VERIFIED') toast.success({ title: 'Kết quả mô phỏng', message });
  else if (status === 'FAILED_CONFIRMED') toast.error({ title: 'Kết quả mô phỏng', message });
  else if (['PENDING', 'UNKNOWN', 'RECONCILIATION_REQUIRED'].includes(status)) toast.warning({ title: 'Kết quả mô phỏng', message });
  else toast.info({ title: 'Kết quả mô phỏng', message });
}

function paymentStatusText(status: NonNullable<OrderSnapshot['paymentSummary']>['status']): string {
  return ({ UNPAID: 'Chưa thanh toán', PENDING: 'Đang xác minh', PAID: 'Đã xác nhận thanh toán', FAILED: 'Thanh toán thất bại', EXPIRED: 'Hết hạn thanh toán', CANCELLED: 'Đã hủy phương thức thanh toán' } satisfies Record<typeof status, string>)[status];
}

function attemptStatusText(status: NonNullable<OrderSnapshot['paymentSummary']>['attempts'][number]['status']): string {
  return ({ READY_TO_SUBMIT: 'Chưa bắt đầu', SUBMITTING: 'Đang gửi yêu cầu', PENDING: 'Đang xác minh', UNKNOWN: 'Chưa rõ kết quả', FAILED_CONFIRMED: 'Đã xác minh thất bại', SUCCEEDED_VERIFIED: 'Đã xác minh kết quả', CANCELLED: 'Đã hủy lần thử', EXPIRED: 'Lần thử đã hết hạn' } satisfies Record<typeof status, string>)[status];
}

function orderStatusText(status: OrderSnapshot['status']): string {
  return ({ PENDING_PAYMENT: 'Chờ thanh toán', CONFIRMED: 'Đã xác nhận', PROCESSING: 'Đang chuẩn bị', SHIPPING: 'Đang giao', COMPLETED: 'Đã hoàn tất', CANCELLED: 'Đã hủy' } satisfies Record<typeof status, string>)[status];
}

export default function LocalPaymentSimulatorPage() {
  const { orderId = '' } = useParams();
  const [order, setOrder] = useState<OrderSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyScenario, setBusyScenario] = useState<LocalPaymentSimulatorScenario | null>(null);
  const [retryBusy, setRetryBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setOrder(await getCustomerOrder(orderId));
    } catch (reason) {
      setOrder(null);
      setError(reason instanceof Error ? reason.message : 'Chưa tải được đơn hàng.');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => { void reload(); }, [reload]);

  async function runScenario(scenario: LocalPaymentSimulatorScenario) {
    if (!order || busyScenario) return;
    setBusyScenario(scenario);
    setError('');
    try {
      const result = await createLocalPaymentSimulatorAction(order.id, scenario);
      notifySimulatorResult(toast, result.status, `${actionResultText(result.status)}${result.duplicate ? ' Sự kiện trùng đã được bỏ qua.' : ''}`);
      await reload();
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa xử lý được kịch bản mô phỏng. Hãy tải lại đơn rồi thử lại.');
    } finally {
      setBusyScenario(null);
    }
  }

  async function retryFailedAttempt() {
    if (!order || retryBusy) return;
    setRetryBusy(true);
    setError('');
    try {
      await retryCustomerPaymentAttempt(order.id);
      toast.info({ title: 'Kết quả mô phỏng', message: 'Đã bắt đầu một lần thử mô phỏng mới cùng phương thức. Hạn thanh toán của đơn không thay đổi.' });
      await reload();
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa bắt đầu được lần thử mới. Hãy tải lại đơn hàng.');
    } finally {
      setRetryBusy(false);
    }
  }

  const simulatorOrder = order?.simulationProviderId === 'LOCAL_SIMULATOR' &&
    order.paymentSummary?.method === 'LOCAL_SIMULATOR' && order.paymentSummary.providerId === 'LOCAL_SIMULATOR';
  const terminal = order?.status === 'CANCELLED' || order?.status === 'CONFIRMED' || order?.status === 'PROCESSING' ||
    order?.status === 'SHIPPING' || order?.status === 'COMPLETED';
  const currentAttempt = order?.paymentSummary?.attempts.at(-1);
  const canRetry = Boolean(order?.paymentSummary?.status === 'FAILED' && typeof order.paymentSummary.paymentDueAt === 'string' && currentAttempt?.status === 'FAILED_CONFIRMED' &&
    Date.now() < Date.parse(order.paymentSummary.paymentDueAt));
  const scenarioList = scenarios.filter(({ id }) => {
    if (terminal || currentAttempt?.status === 'FAILED_CONFIRMED') return ['QUERY', 'DUPLICATE_CALLBACK', 'LATE_RECEIPT', 'DELAYED_CALLBACK'].includes(id);
    return true;
  });

  return (
    <main className="mx-auto w-full max-w-screen-xl px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SectionHeading
          icon={<ReceiptText className="size-4" />}
          title="Thanh toán mô phỏng"
          titleId="local-simulator-heading"
          level="h1"
          className="mb-0"
        />
        {order && <Link to={`/orders/${encodeURIComponent(order.id)}`} className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><ArrowLeft aria-hidden="true" className="size-4" />Quay lại đơn hàng</Link>}
      </div>

      {loading && <div className="mt-5 border-y border-line py-8"><LoadingStatus>Đang tải trạng thái mô phỏng…</LoadingStatus></div>}
      {error && <FormMessage title="Không thể tải hoặc xử lý mô phỏng" message={error} className="mt-5" action={<Button type="button" variant="outline" onClick={() => void reload()}>Tải lại đơn hàng</Button>} />}
      {!loading && order && !simulatorOrder && <FormMessage title="Đơn này không dùng thanh toán mô phỏng" message="Chỉ đơn được máy chủ đánh dấu LOCAL_SIMULATOR mới có thể mở trang này." className="mt-5" />}

      {!loading && order && simulatorOrder && <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="simulator-scenarios-heading" className="grid content-start gap-5 border border-line bg-surface p-5 sm:p-6">
          <FormMessage
            title="Thanh toán mô phỏng — không dùng tiền thật"
            message="Các nút bên dưới chỉ tạo sự kiện trong cơ sở dữ liệu local. Không gọi VNPAY/ngân hàng, không gửi thông báo và không chuyển tiền thật."
            variant="info"
          />
          <div>
            <h2 id="simulator-scenarios-heading" className="text-lg font-semibold text-ink">Kết quả mô phỏng</h2>
            <p className="mt-1 text-sm leading-6 text-secondary-text">Chọn một tình huống để kiểm tra hành vi của cùng đơn và lần thử hiện tại.</p>
          </div>
          {canRetry && <Button type="button" variant="outline" className="min-h-11 w-fit" disabled={retryBusy || busyScenario !== null} aria-busy={retryBusy} onClick={() => void retryFailedAttempt()}>{retryBusy ? 'Đang thử lại…' : 'Thử lại thanh toán mô phỏng'}</Button>}
          <div className="grid gap-3 sm:grid-cols-2">
            {scenarioList.map(({ id, label, helper }) => (
              <div key={id} className="flex min-w-0 flex-col items-start gap-2 border-t border-line pt-3">
                <p className="m-0 font-medium text-ink">{label}</p>
                <p className="m-0 flex-1 text-sm leading-6 text-secondary-text">{helper}</p>
                <Button type="button" variant="outline" className="min-h-11 w-full sm:w-auto" disabled={busyScenario !== null} aria-busy={busyScenario === id} onClick={() => void runScenario(id)}>
                  {busyScenario === id ? 'Đang xử lý…' : label}
                </Button>
              </div>
            ))}
          </div>
        </section>

        <aside className="h-fit border border-line bg-surface p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-ink">Trạng thái đơn</h2>
          <dl className="mt-4 grid gap-3 border-t border-line pt-4 text-sm">
            <div><dt className="text-secondary-text">Mã đơn</dt><dd className="mt-1 break-all font-medium text-ink">{order.orderCode}</dd></div>
            <div><dt className="text-secondary-text">Trạng thái đơn hàng</dt><dd className="mt-1 font-medium text-ink">{orderStatusText(order.status)}</dd></div>
            <div><dt className="text-secondary-text">Trạng thái thanh toán</dt><dd className="mt-1 font-medium text-ink">{order.paymentSummary ? paymentStatusText(order.paymentSummary.status) : 'Chưa có trạng thái'}</dd></div>
            <div><dt className="text-secondary-text">Lần thử hiện tại</dt><dd className="mt-1 font-medium text-ink">{order.paymentSummary?.attempts.at(-1) ? attemptStatusText(order.paymentSummary.attempts.at(-1)!.status) : 'Chưa có lần thử'}</dd></div>
            <div><dt className="text-secondary-text">Hạn thanh toán</dt><dd className="mt-1 text-ink">{order.paymentSummary?.paymentDueAt ? new Date(order.paymentSummary.paymentDueAt).toLocaleString('vi-VN') : 'Không có'}</dd></div>
            <div><dt className="text-secondary-text">Kết thúc xác minh</dt><dd className="mt-1 text-ink">{order.paymentSummary?.verificationEndsAt ? new Date(order.paymentSummary.verificationEndsAt).toLocaleString('vi-VN') : 'Không có'}</dd></div>
          </dl>
          {order.status === 'CANCELLED' && <p role="status" className="mt-4 border-t border-line pt-4 text-sm leading-6 text-secondary-text">Đơn vẫn giữ trạng thái đã hủy. Khoản nhận đến sau đó chỉ được đối soát; đơn không được mở lại.</p>}
        </aside>
      </div>}
    </main>
  );
}
