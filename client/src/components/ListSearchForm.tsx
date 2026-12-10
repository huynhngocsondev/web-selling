import { useRef, type FormEvent, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import FormField from './FormField';
import { Button } from './ui/button';
import { Input } from './ui/input';

interface ListSearchFormProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  placeholder?: string;
  maxLength?: number;
  className?: string;
  fieldsClassName?: string;
  children?: ReactNode;
  onClear?: () => void;
  clearDisabled?: boolean;
  inlineActions?: boolean;
}

export default function ListSearchForm({
  id,
  label,
  value,
  onChange,
  onSubmit,
  placeholder,
  maxLength = 100,
  className = '',
  fieldsClassName = '',
  children,
  onClear,
  clearDisabled = false,
  inlineActions = false,
}: ListSearchFormProps) {
  const { t } = useTranslation('common');
  const submitButtonClicked = useRef(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const activeElement = document.activeElement;
    const submittedFromSearch =
      activeElement instanceof HTMLInputElement &&
      activeElement.id === id &&
      (activeElement.type === 'search' || activeElement.type === 'text');
    const submittedFromButton = submitButtonClicked.current;
    submitButtonClicked.current = false;
    if (!submittedFromSearch && !submittedFromButton) {
      event.preventDefault();
      return;
    }
    onSubmit(event);
  }

  const actions = (
    <div
      className={`flex items-end gap-2 ${inlineActions ? '' : 'border-t border-line pt-3 sm:justify-end'}`}
    >
      <Button
        type="submit"
        variant="outline"
        className="min-h-11 min-w-0 flex-1 sm:flex-none"
        onClick={(event) => {
          if (event.detail > 0 || document.activeElement === event.currentTarget)
            submitButtonClicked.current = true;
        }}
      >
        <Search aria-hidden="true" />
        {t('actions.searchButton')}
      </Button>
      {onClear && (
        <Button
          type="button"
          variant="outline"
          className="min-h-11 min-w-0 flex-1 sm:flex-none"
          disabled={clearDisabled}
          onClick={onClear}
        >
          {t('actions.clearFilters')}
        </Button>
      )}
    </div>
  );

  return (
    <form role="search" onSubmit={handleSubmit} className={`grid min-w-0 gap-4 ${className}`}>
      <div className={`grid min-w-0 gap-3 ${fieldsClassName}`}>
        <FormField id={id} label={label}>
          <Input
            id={id}
            type="search"
            maxLength={maxLength}
            value={value}
            placeholder={placeholder}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
        </FormField>
        {children}
        {inlineActions && actions}
      </div>
      {!inlineActions && (
        <div className="flex flex-col-reverse gap-2 border-t border-line pt-3 sm:flex-row sm:justify-end">
          {actions}
        </div>
      )}
    </form>
  );
}
