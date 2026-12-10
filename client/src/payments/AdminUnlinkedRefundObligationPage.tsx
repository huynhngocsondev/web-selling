import { useEffect, useState } from 'react';
import { PackageCheck } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  AuthApiError,
  getAdminUnlinkedRefundObligation,
  type AdminUnlinkedRefundObligationDto,
} from '../api';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import RefundWorkflowSteps from './RefundWorkflowSteps';
import { formatDateTime, formatVnd } from '../lib/format';
import i18n from '../i18n';

export default function AdminUnlinkedRefundObligationPage() {
  const { t } = useTranslation('payment');
  const money = (value: string | null) =>
    value !== null && /^\d+$/.test(value) ? formatVnd(value) : t('unlinked.noData');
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
    void getAdminUnlinkedRefundObligation(obligationId)
      .then((value) => {
        if (active) setRecord(value);
      })
      .catch((reason: unknown) => {
        if (active)
          setError(reason instanceof AuthApiError ? reason.message : i18n.t('payment:unlinked.loadFallback'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [obligationId, retry]);

  return (
    <div className="grid gap-6">
      <SectionHeading
        icon={<PackageCheck className="size-4" />}
        title={t('unlinked.title')}
        titleId="admin-unlinked-obligation-heading"
        description={t('unlinked.description')}
        level="h1"
      />
      <Link
        to="/admin/refunds"
        className="min-h-11 w-fit text-forest underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {t('unlinked.back')}
      </Link>
      {loading && <LoadingStatus>{t('unlinked.loading')}</LoadingStatus>}
      {error && (
        <FormMessage
          title={t('unlinked.errorTitle')}
          message={error}
          action={
            <Button type="button" variant="outline" onClick={() => setRetry((value) => value + 1)}>
              {t('unlinked.reload')}
            </Button>
          }
        />
      )}
      {record && (
        <>
          {record.demoOnly && (
            <FormMessage title={t('unlinked.demoTitle')} message={t('unlinked.demoMessage')} variant="info" />
          )}
          <RefundWorkflowSteps
            steps={[
              { title: t('unlinked.steps.review'), state: record.workflowStages[0]?.state ?? 'missing' },
              { title: t('unlinked.steps.inspection'), state: record.workflowStages[1]?.state ?? 'missing' },
              { title: t('unlinked.steps.obligation'), state: record.workflowStages[2]?.state ?? 'missing' },
              { title: t('unlinked.steps.refund'), state: record.workflowStages[3]?.state ?? 'missing' },
            ]}
          />
          <section
            className="grid gap-4 border border-line bg-surface p-5 sm:p-6"
            aria-labelledby="orphan-obligation-info"
          >
            <h2 id="orphan-obligation-info" className="text-lg font-semibold text-ink">
              {t('unlinked.infoTitle')}
            </h2>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-secondary-text">{t('unlinked.obligationId')}</dt>
                <dd className="mt-1 break-all font-medium text-ink">{record.id}</dd>
              </div>
              <div>
                <dt className="text-secondary-text">{t('unlinked.requestId')}</dt>
                <dd className="mt-1 break-all text-ink">{record.requestId}</dd>
              </div>
              <div>
                <dt className="text-secondary-text">{t('unlinked.customer')}</dt>
                <dd className="mt-1 text-ink">{record.customerName || t('unlinked.noData')}</dd>
              </div>
              <div>
                <dt className="text-secondary-text">{t('unlinked.order')}</dt>
                <dd className="mt-1">
                  {record.order ? (
                    <Link
                      to={`/admin/orders/${encodeURIComponent(record.order.id)}?q=${encodeURIComponent(record.order.orderCode)}`}
                      className="text-forest underline underline-offset-4"
                    >
                      {record.order.orderCode}
                    </Link>
                  ) : (
                    t('unlinked.noData')
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-secondary-text">{t('unlinked.status')}</dt>
                <dd className="mt-1 text-ink">{record.status}</dd>
              </div>
              <div>
                <dt className="text-secondary-text">{t('unlinked.created')}</dt>
                <dd className="mt-1 text-ink">
                  {record.createdAt ? formatDateTime(record.createdAt) : t('unlinked.noData')}
                </dd>
              </div>
              <div>
                <dt className="text-secondary-text">{t('unlinked.target')}</dt>
                <dd className="mt-1 whitespace-nowrap tabular-nums text-ink">
                  {money(record.targetAmountVnd)}
                </dd>
              </div>
              <div>
                <dt className="text-secondary-text">{t('unlinked.refunded')}</dt>
                <dd className="mt-1 whitespace-nowrap tabular-nums text-ink">
                  {money(record.amountRefundedVnd)}
                </dd>
              </div>
            </dl>
            <p
              role="status"
              className="m-0 border border-line bg-surface-muted p-3 text-sm leading-6 text-ink"
            >
              {t('unlinked.readOnly')}
            </p>
          </section>
        </>
      )}
    </div>
  );
}
