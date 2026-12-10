import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ReceiptText } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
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
import i18n from '../i18n';
import { formatDateTime } from '../lib/format';

const scenarios: LocalPaymentSimulatorScenario[] = [
  'SUCCESS',
  'FAILURE',
  'PENDING',
  'TIMEOUT_UNKNOWN',
  'DELAYED_CALLBACK',
  'DUPLICATE_CALLBACK',
  'LATE_RECEIPT',
  'QUERY',
];

function actionResultText(status: string): string {
  switch (status) {
    case 'SUCCEEDED_VERIFIED':
    case 'FAILED_CONFIRMED':
    case 'PENDING':
    case 'UNKNOWN':
    case 'RECONCILIATION_REQUIRED':
    case 'UNPAID':
    case 'FAILED':
    case 'CANCELLED':
    case 'EXPIRED':
    case 'READY_TO_SUBMIT':
    case 'SUBMITTING':
      return i18n.t(`payment:simulator.result.${status}`);
    default:
      return i18n.t('payment:simulator.result.fallback');
  }
}

function notifySimulatorResult(toast: ReturnType<typeof useToast>, status: string, message: string) {
  const title = i18n.t('payment:simulator.result.title');
  if (status === 'SUCCEEDED_VERIFIED') toast.success({ title, message });
  else if (status === 'FAILED_CONFIRMED') toast.error({ title, message });
  else if (['PENDING', 'UNKNOWN', 'RECONCILIATION_REQUIRED'].includes(status))
    toast.warning({ title, message });
  else toast.info({ title, message });
}

export default function LocalPaymentSimulatorPage() {
  const { t } = useTranslation('payment');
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
      setError(reason instanceof Error ? reason.message : i18n.t('payment:simulator.loadFallback'));
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function runScenario(scenario: LocalPaymentSimulatorScenario) {
    if (!order || busyScenario) return;
    setBusyScenario(scenario);
    setError('');
    try {
      const result = await createLocalPaymentSimulatorAction(order.id, scenario);
      notifySimulatorResult(
        toast,
        result.status,
        `${actionResultText(result.status)}${result.duplicate ? i18n.t('payment:simulator.result.duplicate') : ''}`,
      );
      await reload();
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : t('simulator.actionFallback'));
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
      toast.info({ title: t('simulator.result.title'), message: t('simulator.result.retryStarted') });
      await reload();
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : t('simulator.retryFallback'));
    } finally {
      setRetryBusy(false);
    }
  }

  const simulatorOrder =
    order?.simulationProviderId === 'LOCAL_SIMULATOR' &&
    order.paymentSummary?.method === 'LOCAL_SIMULATOR' &&
    order.paymentSummary.providerId === 'LOCAL_SIMULATOR';
  const terminal =
    order?.status === 'CANCELLED' ||
    order?.status === 'CONFIRMED' ||
    order?.status === 'PROCESSING' ||
    order?.status === 'SHIPPING' ||
    order?.status === 'COMPLETED';
  const currentAttempt = order?.paymentSummary?.attempts.at(-1);
  const canRetry = Boolean(
    order?.paymentSummary?.status === 'FAILED' &&
    typeof order.paymentSummary.paymentDueAt === 'string' &&
    currentAttempt?.status === 'FAILED_CONFIRMED' &&
    Date.now() < Date.parse(order.paymentSummary.paymentDueAt),
  );
  const scenarioList = scenarios.filter((id) => {
    if (terminal || currentAttempt?.status === 'FAILED_CONFIRMED')
      return ['QUERY', 'DUPLICATE_CALLBACK', 'LATE_RECEIPT', 'DELAYED_CALLBACK'].includes(id);
    return true;
  });

  return (
    <main className="mx-auto w-full max-w-screen-xl px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SectionHeading
          icon={<ReceiptText className="size-4" />}
          title={t('simulator.title')}
          titleId="local-simulator-heading"
          level="h1"
          className="mb-0"
        />
        {order && (
          <Link
            to={`/orders/${encodeURIComponent(order.id)}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            {t('simulator.backToOrder')}
          </Link>
        )}
      </div>

      {loading && (
        <div className="mt-5 border-y border-line py-8">
          <LoadingStatus>{t('simulator.loading')}</LoadingStatus>
        </div>
      )}
      {error && (
        <FormMessage
          title={t('simulator.errorTitle')}
          message={error}
          className="mt-5"
          action={
            <Button type="button" variant="outline" onClick={() => void reload()}>
              {t('simulator.reload')}
            </Button>
          }
        />
      )}
      {!loading && order && !simulatorOrder && (
        <FormMessage
          title={t('simulator.wrongOrderTitle')}
          message={t('simulator.wrongOrderMessage')}
          className="mt-5"
        />
      )}

      {!loading && order && simulatorOrder && (
        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section
            aria-labelledby="simulator-scenarios-heading"
            className="grid content-start gap-5 border border-line bg-surface p-5 sm:p-6"
          >
            <FormMessage
              title={t('simulator.noticeTitle')}
              message={t('simulator.noticeMessage')}
              variant="info"
            />
            <div>
              <h2 id="simulator-scenarios-heading" className="text-lg font-semibold text-ink">
                {t('simulator.resultsTitle')}
              </h2>
              <p className="mt-1 text-sm leading-6 text-secondary-text">
                {t('simulator.resultsDescription')}
              </p>
            </div>
            {canRetry && (
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-fit"
                disabled={retryBusy || busyScenario !== null}
                aria-busy={retryBusy}
                onClick={() => void retryFailedAttempt()}
              >
                {retryBusy ? t('simulator.retrying') : t('simulator.retry')}
              </Button>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {scenarioList.map((id) => (
                <div key={id} className="flex min-w-0 flex-col items-start gap-2 border-t border-line pt-3">
                  <p className="m-0 font-medium text-ink">{t(`simulator.scenarios.${id}.label`)}</p>
                  <p className="m-0 flex-1 text-sm leading-6 text-secondary-text">
                    {t(`simulator.scenarios.${id}.helper`)}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 w-full sm:w-auto"
                    disabled={busyScenario !== null}
                    aria-busy={busyScenario === id}
                    onClick={() => void runScenario(id)}
                  >
                    {busyScenario === id ? t('simulator.processing') : t(`simulator.scenarios.${id}.label`)}
                  </Button>
                </div>
              ))}
            </div>
          </section>

          <aside className="h-fit border border-line bg-surface p-5 sm:p-6">
            <h2 className="text-lg font-semibold text-ink">{t('simulator.orderHeading')}</h2>
            <dl className="mt-4 grid gap-3 border-t border-line pt-4 text-sm">
              <div>
                <dt className="text-secondary-text">{t('simulator.orderCode')}</dt>
                <dd className="mt-1 break-all font-medium text-ink">{order.orderCode}</dd>
              </div>
              <div>
                <dt className="text-secondary-text">{t('simulator.orderState')}</dt>
                <dd className="mt-1 font-medium text-ink">{t(`simulator.orderStatus.${order.status}`)}</dd>
              </div>
              <div>
                <dt className="text-secondary-text">{t('simulator.paymentState')}</dt>
                <dd className="mt-1 font-medium text-ink">
                  {order.paymentSummary
                    ? t(`simulator.paymentStatus.${order.paymentSummary.status}`)
                    : t('simulator.noStatus')}
                </dd>
              </div>
              <div>
                <dt className="text-secondary-text">{t('simulator.attempt')}</dt>
                <dd className="mt-1 font-medium text-ink">
                  {order.paymentSummary?.attempts.at(-1)
                    ? t(`simulator.attemptStatus.${order.paymentSummary.attempts.at(-1)!.status}`)
                    : t('simulator.noAttempt')}
                </dd>
              </div>
              <div>
                <dt className="text-secondary-text">{t('simulator.paymentDue')}</dt>
                <dd className="mt-1 text-ink">
                  {order.paymentSummary?.paymentDueAt
                    ? formatDateTime(order.paymentSummary.paymentDueAt)
                    : t('simulator.notAvailable')}
                </dd>
              </div>
              <div>
                <dt className="text-secondary-text">{t('simulator.verificationEnds')}</dt>
                <dd className="mt-1 text-ink">
                  {order.paymentSummary?.verificationEndsAt
                    ? formatDateTime(order.paymentSummary.verificationEndsAt)
                    : t('simulator.notAvailable')}
                </dd>
              </div>
            </dl>
            {order.status === 'CANCELLED' && (
              <p
                role="status"
                className="mt-4 border-t border-line pt-4 text-sm leading-6 text-secondary-text"
              >
                {t('simulator.cancelledNotice')}
              </p>
            )}
          </aside>
        </div>
      )}
    </main>
  );
}
