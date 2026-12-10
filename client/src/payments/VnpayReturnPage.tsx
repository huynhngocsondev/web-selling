import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { getVnpayReturnOrder } from '../api';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import i18n from '../i18n';

/** Return parameters never change payment state; only resolve the customer's order to read its backend status. */
export default function VnpayReturnPage() {
  const { t } = useTranslation('payment');
  const location = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(location.search);
    const refs = params.getAll('vnp_TxnRef');
    if (refs.length !== 1 || !/^[A-Za-z0-9]{1,100}$/.test(refs[0]!)) {
      setError(i18n.t('payment:return.referenceMissing'));
      return;
    }
    void getVnpayReturnOrder(refs[0]!)
      .then((id) => {
        if (active)
          navigate(`/orders/${encodeURIComponent(id)}`, {
            replace: true,
            state: { vnpayCancellationRequested: params.get('vnp_ResponseCode') === '24' },
          });
      })
      .catch((reason) => {
        if (active)
          setError(reason instanceof Error ? reason.message : i18n.t('payment:return.loadFallback'));
      });
    return () => {
      active = false;
    };
  }, [location.search, navigate]);
  return (
    <section className="mx-auto max-w-screen-xl px-4 py-8">
      <h1 className="text-xl font-semibold text-ink">{t('return.title')}</h1>
      {error ? (
        <FormMessage
          title={t('return.errorTitle')}
          message={error}
          className="mt-4"
          action={
            <Link className="text-forest underline underline-offset-4" to="/orders">
              {t('return.ordersLink')}
            </Link>
          }
        />
      ) : (
        <div className="mt-4">
          <LoadingStatus>{t('return.loading')}</LoadingStatus>
        </div>
      )}
    </section>
  );
}
