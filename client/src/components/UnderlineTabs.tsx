import type { KeyboardEvent } from 'react';

export interface UnderlineTabOption<Value extends string = string> {
  value: Value;
  label: string;
}

export function underlineTabId(id: string, value: string): string {
  return `${id}-${value}-tab`;
}

export function underlineTabPanelId(id: string, value: string): string {
  return `${id}-${value}-panel`;
}

export default function UnderlineTabs<Value extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: Value;
  options: readonly UnderlineTabOption<Value>[];
  onChange: (value: Value) => void;
}) {
  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex: number | undefined;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % options.length;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + options.length) % options.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = options.length - 1;
    if (nextIndex === undefined) return;
    event.preventDefault();
    const next = options[nextIndex];
    if (!next) return;
    onChange(next.value);
    window.requestAnimationFrame(() => document.getElementById(underlineTabId(id, next.value))?.focus());
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      aria-orientation="horizontal"
      className="flex min-w-0 flex-nowrap items-end gap-6 overflow-x-auto overflow-y-hidden border-b border-border"
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            id={underlineTabId(id, option.value)}
            role="tab"
            aria-selected={selected}
            aria-controls={underlineTabPanelId(id, option.value)}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            style={selected ? { fontWeight: 'var(--type-heading-weight)' } : undefined}
            className={`-mb-px inline-flex min-h-11 shrink-0 items-center border-b-2 bg-transparent px-2 text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${selected ? 'border-forest font-semibold text-forest' : 'border-transparent font-normal text-secondary-text hover:text-ink'}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
