import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import AdminAccountsPanel from '../auth/AdminAccountsPanel';
import AdminStaffForm from '../auth/AdminStaffForm';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';

export default function AdminAccountsPage() {
  const { t } = useTranslation('account');
  const toast = useToast();
  const [refreshKey, setRefreshKey] = useState(0);
  const [staffCreatedNotice, setStaffCreatedNotice] = useState(false);

  return (
    <section aria-labelledby="admin-accounts-heading" className="mx-auto max-w-screen-2xl">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 id="admin-accounts-heading" className="text-3xl font-semibold tracking-tight text-ink">
            {t('adminPage.title')}
          </h1>
          <p className="mt-2 text-sm leading-6 text-secondary-text">{t('adminPage.description')}</p>
        </div>
        <AdminStaffForm
          onCreated={() => {
            setRefreshKey((value) => value + 1);
            setStaffCreatedNotice(true);
            toast.success({
              title: t('adminPage.createSuccessTitle'),
              message: t('adminPage.createSuccessMessage'),
            });
          }}
        />
      </header>
      {staffCreatedNotice && (
        <div className="mt-5">
          <FormMessage
            variant="info"
            title={t('adminPage.noticeTitle')}
            message={t('adminPage.noticeMessage')}
          />
        </div>
      )}
      <div className="mt-7 min-w-0 border border-border bg-surface p-4 sm:p-6">
        <AdminAccountsPanel refreshKey={refreshKey} />
      </div>
    </section>
  );
}
