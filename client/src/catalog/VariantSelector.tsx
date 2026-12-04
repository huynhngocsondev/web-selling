import { Check } from 'lucide-react';
import { catalogImageSrc } from '../api';
import {
  BASE_VARIANT_GROUP_KEY,
  BASE_VARIANT_VALUE,
  isSelectionComplete,
  type VariantGroup,
  type VariantOption,
  type VariantSelection,
} from './variant-selection';

function optionStatus(option: VariantOption): { text: string; className: string } | null {
  if (option.disabledReason === 'INACTIVE') {
    return { text: 'Ngừng hoạt động', className: 'text-secondary-text' };
  }
  if (option.availability === 'OUT_OF_STOCK') {
    return { text: 'Hết hàng', className: 'text-status-inactive-ink' };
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
  const baseSelected = selection[BASE_VARIANT_GROUP_KEY] === BASE_VARIANT_VALUE;
  const hasSelection = Object.keys(selection).length > 0;
  const complete = isSelectionComplete(groups, selection);

  return (
    <section aria-labelledby="variant-selector-heading" className="mt-7 border-t border-line pt-5">
      <h2 id="variant-selector-heading" className="text-base font-semibold text-ink">Chọn phiên bản</h2>
      <p id="variant-selector-hint" className="mt-1 text-sm text-secondary-text" role="status">
        {baseSelected
          ? 'Bạn đang xem phiên bản gốc. Bấm lại lựa chọn đó để bỏ chọn.'
          : complete
            ? 'Đã chọn đủ thuộc tính. Kiểm tra SKU, giá và tình trạng bên dưới.'
            : hasSelection
              ? 'Bấm lại lựa chọn đang chọn để bỏ; chọn đủ các nhóm để xem đúng SKU và giá.'
              : 'Chọn đủ các nhóm dưới đây để xem đúng SKU và giá.'}
      </p>

      {groups.map((group) => (
        <fieldset key={group.key} className="mt-5">
          <legend className="text-sm font-semibold text-ink">{group.label}</legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {group.options.map((option, index) => {
              const status = optionStatus(option);
              const statusId = `variant-${group.key}-${index}-status`;
              const checked = selection[group.key] === option.value;
              return (
                <label key={`${group.key}-${option.value}`} className="block" title={status?.text}>
                  <input
                    type="radio"
                    name={`variant-${group.key}`}
                    value={option.value}
                    checked={checked}
                    disabled={option.disabled}
                    aria-describedby={status ? statusId : undefined}
                    onClick={() => { if (checked) onChange(group.key, option.value); }}
                    onChange={() => onChange(group.key, option.value)}
                    className="peer sr-only"
                  />
                  <span className="flex min-h-11 min-w-11 items-center gap-2 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink motion-safe:transition-colors hover:border-line-hover hover:bg-surface-muted peer-checked:border-forest peer-checked:bg-surface-muted peer-checked:text-forest peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 peer-focus-visible:border-forest peer-disabled:cursor-not-allowed peer-disabled:border-line peer-disabled:bg-surface-muted peer-disabled:text-secondary-text">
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
                      {status && <span id={statusId} className={`mt-0.5 text-xs ${status.className}`}>{status.text}</span>}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
    </section>
  );
}
