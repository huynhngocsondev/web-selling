import { useRef, type KeyboardEvent } from 'react';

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
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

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
    refs.current[nextIndex]?.focus();
  }

  return (
    <div role="tablist" aria-label={label} className="flex min-w-0 gap-5 overflow-x-auto border-b border-line">
      {options.map((option, index) => {
        const selected = option.value === value;
        return <button
          key={option.value}
          ref={(node) => { refs.current[index] = node; }}
          id={underlineTabId(id, option.value)}
          type="button"
          role="tab"
          aria-selected={selected}
          aria-controls={underlineTabPanelId(id, option.value)}
          tabIndex={selected ? 0 : -1}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => handleKeyDown(event, index)}
          className={`min-h-11 shrink-0 border-b-2 px-1 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${selected ? 'border-forest font-semibold text-forest' : 'border-transparent font-medium text-secondary-text hover:text-ink'}`}
        >
          {option.label}
        </button>;
      })}
    </div>
  );
}
