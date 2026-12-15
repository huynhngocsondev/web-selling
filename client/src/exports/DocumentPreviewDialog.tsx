import { useEffect, useState, type RefObject } from 'react';
import { Download, X } from 'lucide-react';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { downloadCsv } from './download-document';
import type { PrintableDocument } from './pdf-documents';

type Labels = {
  title: string;
  preparing: string;
  error: string;
  errorDetail: string;
  csv: string;
  close: string;
  retry: string;
  downloadError: string;
};

const vietnamese: Labels = {
  title: 'Xem trước phiếu bán hàng',
  preparing: 'Đang tạo tài liệu…',
  error: 'Không tạo được bản xem trước',
  errorDetail: 'Hãy thử lại hoặc đóng cửa sổ này.',
  csv: 'Tải CSV',
  close: 'Đóng',
  retry: 'Thử lại',
  downloadError: 'Không tải được CSV. Hãy thử lại.',
};

type PreviewData = PrintableDocument & { csvRows?: readonly (readonly string[])[] };

export default function DocumentPreviewDialog({
  data,
  filenameBase,
  onClose,
  labels = vietnamese,
  returnFocusRef,
  allowCsv = false,
}: {
  data: PreviewData | null;
  filenameBase: string;
  onClose: () => void;
  labels?: Labels;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
  allowCsv?: boolean;
}) {
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState(false);
  const [csvError, setCsvError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!data) return;
    let active = true;
    let url: string | null = null;
    setPdfUrl(null);
    setPdfError(false);
    setCsvError(false);
    void import('./pdf-documents')
      .then(async ({ createDocumentPdf, loadPdfFont }) => createDocumentPdf(data, await loadPdfFont()))
      .then((bytes) => {
        if (!active) return;
        url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }));
        setPdfUrl(url);
      })
      .catch(() => {
        if (active) setPdfError(true);
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [data, attempt]);

  function saveCsv() {
    if (!pdfUrl || !allowCsv || !data?.csvRows) return;
    setCsvError(false);
    try {
      downloadCsv(data.csvRows, `${filenameBase}.csv`);
    } catch {
      setCsvError(true);
    }
  }

  return (
    <Dialog
      open={data !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="flex h-[min(92dvh,60rem)] max-h-none w-[calc(100vw-2rem)] max-w-none flex-col gap-0 overflow-hidden p-0 lg:w-[min(60vw,90rem)]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.focus();
        }}
      >
        <DialogHeader className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-2 sm:px-5">
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-base leading-6 sm:text-lg">{labels.title}</DialogTitle>
            <DialogDescription className="truncate text-xs leading-5 sm:text-sm">
              {data?.subtitle ?? ''}
            </DialogDescription>
          </div>
          {pdfUrl && allowCsv && data?.csvRows && (
            <Button type="button" variant="outline" onClick={saveCsv}>
              <Download aria-hidden="true" className="size-4" />
              <span className="hidden sm:inline">{labels.csv}</span>
              <span className="sm:hidden">CSV</span>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="icon"
            title={labels.close}
            aria-label={labels.close}
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </Button>
        </DialogHeader>
        {(pdfError || csvError) && (
          <FormMessage
            variant="error"
            className="m-3 shrink-0 sm:m-4"
            title={pdfError ? labels.error : labels.downloadError}
            message={pdfError ? labels.errorDetail : labels.downloadError}
            action={
              pdfError ? (
                <Button type="button" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
                  {labels.retry}
                </Button>
              ) : undefined
            }
          />
        )}
        {!pdfUrl && !pdfError && (
          <p
            role="status"
            className="grid min-h-0 flex-1 place-items-center bg-surface-muted text-sm text-secondary-text"
          >
            {labels.preparing}
          </p>
        )}
        {pdfUrl && (
          <iframe
            title={`${labels.title} — PDF`}
            src={pdfUrl}
            className="min-h-0 w-full flex-1 border-0 bg-surface"
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
