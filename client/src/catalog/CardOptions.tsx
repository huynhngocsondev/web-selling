import { Check } from 'lucide-react';
import { Tooltip } from 'radix-ui';
import { useTranslation } from 'react-i18next';
import { catalogImageSrc } from '../api';
import { stableVariantAttributeKey } from './variant-attributes';
import { resolveSwatch } from './swatch-color';
import type { VariantGroup, VariantSelection } from './variant-selection';

export default function CardOptions({
  groups,
  selection,
  choose,
  disabled,
  more,
}: {
  groups: VariantGroup[];
  selection: VariantSelection;
  choose: (key: string, value: string) => void;
  disabled: boolean;
  more?: (trigger: HTMLButtonElement) => void;
}) {
  const { t } = useTranslation('catalog');
  return groups.map((group) => {
    const isColor = stableVariantAttributeKey(group.key) === 'color';
    const options = more ? group.options.filter((o) => o.value !== '') : group.options;
    const shown = more ? options.slice(0, 4) : options;
    const current = options.find((o) => o.value === selection[group.key]);
    if (more && current && !shown.includes(current)) shown[3] = current;
    return (
      <fieldset key={group.key} disabled={disabled} className="min-w-0">
        <legend className={more ? 'sr-only' : 'text-xs text-secondary-text'}>
          {group.label}
          {selection[group.key] && `: ${selection[group.key]}`}
        </legend>
        <Tooltip.Provider>
          <div
            className={
              more
                ? 'flex min-h-11 max-w-full items-center gap-2 overflow-x-auto px-0.5'
                : isColor
                  ? 'flex flex-wrap items-center gap-2 py-2'
                  : 'flex flex-wrap gap-1.5'
            }
          >
            {shown.map((option) => {
              const selected = selection[group.key] === option.value;
              // An omitted attribute is a selectable "not applicable" option, not a color.
              const hasSwatch = isColor && option.value !== '';
              const swatch = hasSwatch ? resolveSwatch(option.value, option.colorHex, option.image) : null;
              const out = option.availability === 'OUT_OF_STOCK';
              const hint =
                option.disabledReason === 'INACTIVE'
                  ? t('detailParts.variantInactive')
                  : out
                    ? t('product.outOfStock')
                    : '';
              const label = hint ? `${option.label} · ${hint}` : option.label;
              const button = (
                <button
                  type="button"
                  key={option.value}
                  aria-label={`${group.label}: ${label}`}
                  title={label}
                  aria-pressed={selected}
                  disabled={option.disabled}
                  onClick={() => choose(group.key, option.value)}
                  className={`relative flex items-center justify-center border text-xs text-ink focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 ${hasSwatch ? 'm-0 box-border size-[30px] shrink-0 rounded-[50%] p-0 after:absolute after:inset-x-0 after:-inset-y-[7px]' : 'my-1 min-h-11 min-w-11 gap-1 rounded-md px-2'} ${selected ? 'border-forest ring-1 ring-forest' : 'border-line-hover'}`}
                >
                  {swatch ? (
                    <span
                      aria-hidden="true"
                      className="flex box-border size-[24px] shrink-0 items-center justify-center overflow-hidden rounded-[50%] border border-dashed border-line-hover"
                      style={{
                        backgroundColor: swatch.kind === 'solid' ? swatch.color : undefined,
                        borderStyle: swatch.kind === 'empty' ? undefined : 'solid',
                      }}
                    >
                      {swatch.kind === 'image' && (
                        <img
                          loading="lazy"
                          alt=""
                          className="size-full object-cover"
                          src={catalogImageSrc(swatch.image.url)}
                        />
                      )}
                    </span>
                  ) : (
                    <span className="px-1">{option.label}</span>
                  )}
                  {out && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-1/2 top-1/2 w-3/4 -translate-x-1/2 -translate-y-1/2 -rotate-45 border-t-2 border-ink"
                    />
                  )}
                  {selected && !isColor && (
                    <Check
                      aria-hidden="true"
                      className="absolute bottom-0 right-0 size-3 rounded-full bg-surface text-forest"
                    />
                  )}
                </button>
              );
              if (!isColor) return button;
              return (
                <Tooltip.Root key={option.value}>
                  <Tooltip.Trigger asChild>{button}</Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content
                      sideOffset={4}
                      collisionPadding={8}
                      className="z-50 max-w-[min(18rem,90vw)] rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink shadow-popover [overflow-wrap:anywhere]"
                    >
                      {label}
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              );
            })}
            {more && options.length > shown.length && (
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={t('product.moreColors', { count: options.length - shown.length })}
                className="min-h-11 min-w-6 text-xs font-semibold text-forest underline"
                onClick={(e) => more(e.currentTarget)}
              >
                +{options.length - shown.length}
              </button>
            )}
          </div>
        </Tooltip.Provider>
      </fieldset>
    );
  });
}
