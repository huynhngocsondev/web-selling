import { Minus, Plus } from 'lucide-react';
import { Input } from './ui/input';
import { useTranslation } from 'react-i18next';
import { Button } from './ui/button';

const maxQuantity = 9_223_372_036_854_775_807n;

export default function QuantityStepper({
  id,
  value,
  disabled = false,
  incrementDisabled = false,
  invalid = false,
  describedBy,
  onChange,
  onStep,
  onBlur,
  onEnter,
}: {
  id: string;
  value: string;
  disabled?: boolean;
  incrementDisabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  onChange: (value: string) => void;
  onStep: (direction: -1 | 1) => void;
  onBlur?: () => void;
  onEnter?: () => void;
}) {
  let canDecrement = false;
  let canIncrement = false;
  if (/^[1-9]\d*$/.test(value)) {
    try {
      const quantity = BigInt(value);
      canDecrement = quantity > 1n;
      canIncrement = quantity < maxQuantity;
    } catch {
      // Invalid user input remains editable; the parent presents its validation message.
    }
  }

  const { t } = useTranslation('common');
  return (
    <div
      role="group"
      className="inline-grid w-fit grid-cols-[repeat(3,2.75rem)] items-stretch rounded-lg border border-line-hover bg-surface"
      aria-label={t('quantity.groupLabel')}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="rounded-l-md rounded-r-none border-0 bg-transparent px-0 hover:bg-surface-muted"
        disabled={disabled || !canDecrement}
        aria-label={t('quantity.decrease')}
        title={t('quantity.decrease')}
        onClick={() => onStep(-1)}
      >
        <Minus aria-hidden="true" />
      </Button>
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={value}
        disabled={disabled}
        title={value}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="h-11 w-11 min-w-0 rounded-none border-x border-y-0 border-line bg-transparent px-0 py-0 text-center text-sm tabular-nums focus-visible:z-10"
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && onEnter) {
            event.preventDefault();
            onEnter();
          }
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="rounded-l-none rounded-r-md border-0 bg-transparent px-0 hover:bg-surface-muted"
        disabled={disabled || incrementDisabled || !canIncrement}
        aria-label={t('quantity.increase')}
        title={t('quantity.increase')}
        onClick={() => onStep(1)}
      >
        <Plus aria-hidden="true" />
      </Button>
    </div>
  );
}
