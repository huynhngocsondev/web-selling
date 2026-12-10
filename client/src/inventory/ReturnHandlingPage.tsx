import { useCallback, useEffect, useState } from 'react';
import { PackageCheck } from 'lucide-react';
import {
  AuthApiError,
  getReturnHandlingQueue,
  submitReturnHandling,
  type ReturnHandlingQueueDto,
} from '../api';
import { useAuth } from '../auth/AuthProvider';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';

type DraftLine = { receivedQty: string; sellableQty: string; unsellableQty: string; note: string };
const emptyLine = (): DraftLine => ({ receivedQty: '0', sellableQty: '0', unsellableQty: '0', note: '' });

export default function ReturnHandlingPage() {
  const toast = useToast();
  const { user } = useAuth();
  const isStaff = user?.role === 'STAFF';
  const [queue, setQueue] = useState<ReturnHandlingQueueDto | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Record<string, DraftLine>>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setQueue(await getReturnHandlingQueue(isStaff));
    } catch (e) {
      setQueue(null);
      setError(e instanceof Error ? e.message : 'Chưa tải được hàng trả cần xử lý.');
    } finally {
      setLoading(false);
    }
  }, [isStaff]);
  useEffect(() => {
    void load();
  }, [load]);
  function update(requestId: string, lineId: string, patch: Partial<DraftLine>) {
    setDrafts((current) => ({
      ...current,
      [requestId]: {
        ...(current[requestId] ?? {}),
        [lineId]: { ...(current[requestId]?.[lineId] ?? emptyLine()), ...patch },
      },
    }));
    setError('');
  }
  async function submit(request: ReturnHandlingQueueDto['requests'][number]) {
    if (busy) return;
    const lines = request.lines.map((line) => ({
      orderItemId: line.orderItemId,
      ...(drafts[request.requestId]?.[line.orderItemId] ?? emptyLine()),
    }));
    if (
      !lines.some((line) => /^[1-9]\d*$/.test(line.receivedQty)) ||
      lines.some(
        (line) =>
          !/^(0|[1-9]\d*)$/.test(line.receivedQty) ||
          !/^(0|[1-9]\d*)$/.test(line.sellableQty) ||
          !/^(0|[1-9]\d*)$/.test(line.unsellableQty) ||
          BigInt(line.receivedQty) !== BigInt(line.sellableQty) + BigInt(line.unsellableQty) ||
          BigInt(line.receivedQty) >
            BigInt(request.lines.find((item) => item.orderItemId === line.orderItemId)!.remainingQty) ||
          (BigInt(line.unsellableQty) > 0n && !line.note.trim()),
      )
    ) {
      setError('Kiểm tra số thực nhận, số bán được, số không bán được và ghi chú cho từng sản phẩm.');
      return;
    }
    setBusy(request.requestId);
    setError('');
    try {
      const result = await submitReturnHandling(request.requestId, lines, isStaff);
      toast.success({ title: 'Đã cập nhật kho', message: 'Đã ghi nhận xử lý hàng trả.' });
      setNotice(
        result.handling.receiptId
          ? 'Đã ghi nhận kết quả kho và lập phiếu nhập cho lượng bán được.'
          : 'Đã ghi nhận xử lý hàng trả. Không lập phiếu nhập vì không có hàng bán được.',
      );
      await load();
    } catch (e) {
      setError(
        e instanceof AuthApiError
          ? e.message
          : e instanceof Error
            ? e.message
            : 'Chưa ghi nhận được kết quả kho.',
      );
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="grid gap-6">
      <SectionHeading
        icon={<PackageCheck aria-hidden="true" className="size-4" />}
        title="Hàng trả cần xử lý"
        description="Ghi nhận số lượng thực nhận và tình trạng hàng. Chỉ hàng bán được mới làm tăng tồn kho."
        level="h1"
      />
      {error && (
        <FormMessage
          title="Chưa hoàn tất thao tác"
          message={error}
          action={
            <Button type="button" variant="outline" onClick={() => void load()}>
              Tải lại
            </Button>
          }
        />
      )}
      {notice && <FormMessage variant="info" title="Đã ghi nhận xử lý hàng trả" message={notice} />}
      {loading && <LoadingStatus>Đang tải yêu cầu trả hàng…</LoadingStatus>}
      {!loading && queue?.requests.length === 0 && (
        <p className="border-y border-line py-5 text-sm text-secondary-text">
          Hiện không có hàng trả nào cần kho xử lý.
        </p>
      )}
      {!loading &&
        queue?.requests.map((request) => (
          <section
            key={request.requestId}
            className="grid gap-4 border border-line bg-surface p-5 sm:p-6"
            aria-labelledby={`return-stock-${request.requestId}`}
          >
            <div>
              <h2 id={`return-stock-${request.requestId}`} className="text-lg font-semibold text-ink">
                Đơn {request.orderCode}
              </h2>
              <p className="mt-1 break-all text-xs text-secondary-text">Mã yêu cầu: {request.requestId}</p>
            </div>
            {request.lines.map((line) => {
              const draft = drafts[request.requestId]?.[line.orderItemId] ?? emptyLine();
              return (
                <fieldset key={line.orderItemId} className="grid gap-3 border-t border-line pt-4">
                  <legend className="font-medium text-ink">
                    {line.productName ?? 'Sản phẩm'} · {line.sku}
                  </legend>
                  <p className="text-sm text-secondary-text">
                    Được duyệt {line.approvedQty} · Đã xử lý theo phiếu cũ {line.legacySellableQty} · Còn có
                    thể ghi nhận {line.remainingQty}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <FormField id={`received-${line.orderItemId}`} label="Thực nhận">
                      <Input
                        id={`received-${line.orderItemId}`}
                        inputMode="numeric"
                        value={draft.receivedQty}
                        disabled={busy === request.requestId}
                        onChange={(e) =>
                          update(request.requestId, line.orderItemId, { receivedQty: e.target.value })
                        }
                      />
                    </FormField>
                    <FormField id={`sellable-${line.orderItemId}`} label="Bán lại được">
                      <Input
                        id={`sellable-${line.orderItemId}`}
                        inputMode="numeric"
                        value={draft.sellableQty}
                        disabled={busy === request.requestId}
                        onChange={(e) =>
                          update(request.requestId, line.orderItemId, { sellableQty: e.target.value })
                        }
                      />
                    </FormField>
                    <FormField id={`unsellable-${line.orderItemId}`} label="Không bán lại được">
                      <Input
                        id={`unsellable-${line.orderItemId}`}
                        inputMode="numeric"
                        value={draft.unsellableQty}
                        disabled={busy === request.requestId}
                        onChange={(e) =>
                          update(request.requestId, line.orderItemId, { unsellableQty: e.target.value })
                        }
                      />
                    </FormField>
                  </div>
                  <FormField
                    id={`note-${line.orderItemId}`}
                    label="Ghi chú tình trạng hàng (bắt buộc nếu không bán lại được)"
                  >
                    <textarea
                      id={`note-${line.orderItemId}`}
                      maxLength={1000}
                      value={draft.note}
                      disabled={busy === request.requestId}
                      onChange={(e) => update(request.requestId, line.orderItemId, { note: e.target.value })}
                      className="min-h-20 w-full border border-line bg-surface px-3 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    />
                  </FormField>
                </fieldset>
              );
            })}
            <Button disabled={busy !== null} onClick={() => void submit(request)}>
              {busy === request.requestId ? 'Đang ghi nhận…' : 'Ghi nhận kết quả kho'}
            </Button>
          </section>
        ))}
    </div>
  );
}
