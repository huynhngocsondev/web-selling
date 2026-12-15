// @jsxRuntime automatic
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { catalogImageSrc } from '../api';
import CardOptions from './CardOptions';
import { stableVariantAttributeKey } from './variant-attributes';
import {
  BASE_VARIANT_GROUP_KEY,
  BASE_VARIANT_VALUE,
  isSelectionComplete,
  type VariantGroup,
  type VariantOption,
  type VariantSelection,
} from './variant-selection';

function optionStatus(option: VariantOption): { key: 'variantInactive' | 'variantOutOfStock' } | null {
  if (option.disabledReason === 'INACTIVE') {
    return { key: 'variantInactive' };
  }
  if (option.availability === 'OUT_OF_STOCK') {
    return { key: 'variantOutOfStock' };
  }
  return null;
}

export default function VariantSelector({
  groups,
  selection,
  onChange,
}: {
  groups: VariantGroup[];
  selection: VariantSelection;
  onChange: (key: string, value: string) => void;
}) {
  const { t } = useTranslation('catalog');
  const baseSelected = selection[BASE_VARIANT_GROUP_KEY] === BASE_VARIANT_VALUE;
  const hasSelection = Object.keys(selection).length > 0;
  const complete = isSelectionComplete(groups, selection);

  return (
    <section aria-labelledby="variant-selector-heading" className="mt-7 border-t border-line pt-5">
      <h2 id="variant-selector-heading" className="text-base font-semibold text-ink">
        {t('detailParts.variantTitle')}
      </h2>
      <p id="variant-selector-hint" className="mt-1 text-sm text-secondary-text" role="status">
        {baseSelected
          ? t('detailParts.variantBaseHint')
          : complete
            ? t('detailParts.variantCompleteHint')
            : hasSelection
              ? t('detailParts.variantPartialHint')
              : t('detailParts.variantEmptyHint')}
      </p>

      {groups.map((group) =>
        stableVariantAttributeKey(group.key) === 'color' ? (
          <div key={group.key} className="mt-5">
            <CardOptions groups={[group]} selection={selection} choose={onChange} disabled={false} />
          </div>
        ) : (
          <fieldset key={group.key} className="mt-5">
            <legend className="text-sm font-semibold text-ink">{group.label}</legend>
            <div className="mt-3 flex flex-wrap gap-2">
              {group.options.map((option, index) => {
                const status = optionStatus(option);
                const outOfStock = status?.key === 'variantOutOfStock';
                const statusId = `variant-${group.key}-${index}-status`;
                const checked = selection[group.key] === option.value;
                return (
                  <label
                    key={`${group.key}-${option.value}`}
                    className="block"
                    title={status ? t(`detailParts.${status.key}`) : undefined}
                  >
                    <input
                      type="radio"
                      name={`variant-${group.key}`}
                      value={option.value}
                      checked={checked}
                      disabled={option.disabled}
                      aria-describedby={status ? statusId : undefined}
                      onClick={() => {
                        if (checked) onChange(group.key, option.value);
                      }}
                      onChange={() => onChange(group.key, option.value)}
                      className="peer sr-only"
                    />
                    <span
                      className={`flex min-h-11 min-w-11 items-center gap-2 rounded-md border px-3 py-2 text-sm motion-safe:transition-colors hover:border-line-hover hover:bg-surface-muted peer-checked:border-forest peer-checked:bg-surface-muted peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 peer-focus-visible:border-forest peer-disabled:cursor-not-allowed peer-disabled:border-line peer-disabled:bg-surface-muted peer-disabled:text-secondary-text ${outOfStock ? 'border-line bg-surface-muted text-secondary-text' : 'border-line bg-surface text-ink peer-checked:text-forest'}`}
                    >
                      {option.image && (
                        <img
                          src={catalogImageSrc(option.image.url)}
                          alt=""
                          className="size-8 shrink-0 rounded-sm border border-line object-cover"
                        />
                      )}
                      {checked && <Check aria-hidden="true" className="size-4 shrink-0" />}
                      <span className="flex flex-col leading-tight">
                        <span className="font-medium">{option.label}</span>
                        {status && (
                          <span
                            id={statusId}
                            className={outOfStock ? 'sr-only' : 'mt-0.5 text-xs text-secondary-text'}
                          >
                            {t(`detailParts.${status.key}`)}
                          </span>
                        )}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ),
      )}
    </section>
  );
}
