import { useEffect, useRef, useState } from 'react';
import {
  decideSaleDeduction, getSaleDeductionDecisions, type SaleDeductionLineDto,
} from '../api';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { formatVnd } from '../payments/admin-financial-utils';

export default function OrderDeductionDecisionPanel({ orderId, orderVersion, onOrderChanged, onDirtyChange }: {
  orderId: string; orderVersion: number; onOrderChanged: () => Promise<void>;
  onDirtyChange?: (key: string, dirty: boolean) => void;
}) {
  const [lines, setLines] = useState<SaleDeductionLineDto[] | null>(null);
  const [eligible, setEligible] = useState(false);
  const [selected, setSelected] = useState<SaleDeductionLineDto | null>(null);
  const [classification, setClassification] = useState<'SALES_DEDUCTION' | 'NOT_DEDUCTION'>('NOT_DEDUCTION');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const key = useRef<string | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const dirtyKey = 'order-deduction';
  useEffect(() => {
    let active = true;
    void getSaleDeductionDecisions(orderId).then((result) => {
      if (active) { setLines(result.items); setEligible(result.eligible); setError(''); }
    }).catch((caught: unknown) => {
      if (!active) return;
      if (typeof caught === 'object' && caught !== null && 'status' in caught && caught.status === 503) {
        setLines(null);
      } else setError(caught instanceof Error ? caught.message : 'Chưa tải được quyết định giảm trừ.');
    });
    return () => { active = false; };
  }, [orderId, orderVersion]);
  const currentDecision = selected ? lines?.find((line) => line.orderItemId === selected.orderItemId)?.decision : undefined;
  const dirty = selected !== null && (
    classification !== (currentDecision?.classification ?? 'NOT_DEDUCTION') ||
    amount !== (currentDecision?.amountVnd ?? '0') ||
    reason !== (currentDecision?.reason ?? '') ||
    evidence !== (currentDecision?.evidenceReference ?? '')
  );
  useEffect(() => {
    onDirtyChange?.(dirtyKey, dirty);
    return () => onDirtyChange?.(dirtyKey, false);
  }, [dirty, dirtyKey, onDirtyChange]);
  if (!lines?.length) return null;
  const amountValid = classification === 'NOT_DEDUCTION'
    ? amount === '0'
    : /^(0|[1-9]\d*)$/.test(amount) && BigInt(amount) > 0n &&
      selected !== null && BigInt(amount) + BigInt(selected.otherDeductionsVnd) <= BigInt(selected.saleAmountVnd);
  function open(line: SaleDeductionLineDto, element: HTMLElement) {
    trigger.current = element;
    setSelected(line);
    setClassification(line.decision?.classification ?? 'NOT_DEDUCTION');
    setAmount(line.decision?.amountVnd ?? '0');
    setReason(line.decision?.reason ?? ''); setEvidence(line.decision?.evidenceReference ?? '');
    setError(''); key.current = null;
  }
  async function save() {
    if (!selected || !amountValid || !reason.trim() || !evidence.trim() || saving) return;
    key.current ??= `sale-deduction-${crypto.randomUUID()}`;
    setSaving(true); setError('');
    try {
      await decideSaleDeduction({
        orderId, orderItemId: selected.orderItemId, expectedVersion: selected.decision?.version ?? 0,
        classification, amountVnd: amount, reason: reason.trim(), evidenceReference: evidence.trim(),
        idempotencyKey: key.current,
      });
      key.current = null; setSelected(null);
      setNotice('Đã lưu quyết định giảm trừ. Việc chuyển tiền và xử lý hàng vẫn là các bước riêng.');
      await onOrderChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Chưa lưu được quyết định. Tải lại đơn để đối chiếu.');
    } finally { setSaving(false); }
  }
  return <section className="border border-line bg-surface p-4 sm:p-6" aria-labelledby="order-sale-deduction-heading">
    <h2 id="order-sale-deduction-heading" ref={heading} tabIndex={-1} className="text-lg font-semibold text-ink">Giảm trừ không nhận lại hàng</h2>
    <p className="mt-2 text-sm text-secondary-text">Phân loại khoản giảm giá trị hàng đã giao theo từng dòng có căn cứ. Thao tác này không hoàn tiền, không nhận hàng về và không thay đổi giá vốn.</p>
    {!eligible && <FormMessage title="Cần đối soát trước" message="Đơn không còn đủ điều kiện hoặc có khoản hoàn ngoại lệ. Không dùng quyết định này để phân loại tiền về muộn hay phần dư." variant="info" className="mt-3" />}
    {error && <FormMessage title="Chưa lưu được quyết định" message={error} className="mt-3" />}
    {notice && <FormMessage title="Đã lưu quyết định" message={notice} variant="success" className="mt-3" />}
    <ul className="mt-4 divide-y divide-line border-t border-line">
      {lines.map((line) => <li key={line.orderItemId} className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="min-w-0 text-sm text-ink">
          <p className="break-all font-medium">{line.sku ?? 'Dòng hàng chưa có mã SKU'}</p>
          <p className="mt-1 text-secondary-text">Giá trị bán {formatVnd(line.saleAmountVnd)} · Giảm trừ khác {formatVnd(line.otherDeductionsVnd)}</p>
          <p className="mt-1">Quyết định hiện tại: {line.decision ? line.decision.classification === 'SALES_DEDUCTION'
            ? formatVnd(line.decision.amountVnd) : 'Không giảm trừ' : 'Chưa phân loại'}</p>
        </div>
        {eligible && <Button type="button" variant="outline" onClick={(event) => open(line, event.currentTarget)}>
          {line.decision ? 'Điều chỉnh quyết định' : 'Phân loại giảm trừ'}
        </Button>}
      </li>)}
    </ul>
    <ConfirmActionDialog open={selected !== null} title="Xác nhận phân loại giảm trừ?"
      description="Chỉ phân loại giá trị bán đã ghi nhận của dòng này. Nếu sửa quyết định, báo cáo ghi một sự kiện bù theo ngày quyết định mới."
      subject={<div className="grid gap-3">
        <label htmlFor="deduction-classification" className="text-sm text-ink">Phân loại
          <select id="deduction-classification" value={classification} className="mt-1 min-h-11 w-full rounded-sm border border-line bg-surface p-2 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            onChange={(event) => { const value = event.target.value as 'SALES_DEDUCTION' | 'NOT_DEDUCTION'; setClassification(value); if (value === 'NOT_DEDUCTION') setAmount('0'); key.current = null; }}>
            <option value="NOT_DEDUCTION">Không giảm trừ</option><option value="SALES_DEDUCTION">Giảm trừ doanh thu hàng</option>
          </select>
        </label>
        {classification === 'SALES_DEDUCTION' && <label htmlFor="deduction-amount" className="text-sm text-ink">Số tiền giảm trừ (VND)
          <Input id="deduction-amount" inputMode="numeric" value={amount} onChange={(event) => { setAmount(event.target.value); key.current = null; }} />
        </label>}
        <label htmlFor="deduction-reason" className="text-sm text-ink">Lý do quyết định
          <Input id="deduction-reason" maxLength={1000} value={reason} onChange={(event) => { setReason(event.target.value); key.current = null; }} />
        </label>
        <label htmlFor="deduction-evidence" className="text-sm text-ink">Tham chiếu biên bản
          <Input id="deduction-evidence" maxLength={1000} value={evidence} onChange={(event) => { setEvidence(event.target.value); key.current = null; }} />
        </label>
      </div>}
      impact="Không ghi nhận đã chuyển tiền hoặc hàng đã về. Kiểm tra chứng từ trước khi xác nhận."
      confirmLabel="Lưu quyết định" pending={saving} triggerRef={trigger} fallbackFocusRef={heading}
      error={selected && (!amountValid || !reason.trim() || !evidence.trim())
        ? <p role="status" className="text-sm text-error">Nhập số tiền trong giới hạn dòng, lý do và tham chiếu biên bản.</p> : undefined}
      onOpenChange={(open) => { if (!open && !saving) setSelected(null); }}
      onConfirm={() => void save()} />
  </section>;
}
