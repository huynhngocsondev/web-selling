import {
  cloneElement,
  isValidElement,
  useRef,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { Ellipsis } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { cn } from '../lib/utils';
import { useTranslation } from 'react-i18next';
import { Button } from './ui/button';

export interface AdminTableMenuAction {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  destructive?: boolean;
}

const compactControlClass =
  'h-11 min-h-11 shrink-0 whitespace-nowrap px-3 text-[0.8125rem] [&_svg]:size-4 md:h-8 md:min-h-8 md:px-2.5';

export default function AdminTableActions({
  recordLabel,
  primary,
  menuActions = [],
  triggerRef,
  onMenuOpen,
  disabled = false,
}: {
  recordLabel: string;
  primary?: ReactElement | null;
  menuActions?: AdminTableMenuAction[];
  triggerRef?: RefObject<HTMLButtonElement | null>;
  onMenuOpen?: (trigger: HTMLButtonElement) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation('common');
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const primaryControl =
    primary && isValidElement<{ className?: string }>(primary)
      ? cloneElement(primary, { className: cn(primary.props.className, compactControlClass) })
      : primary;

  if (!primaryControl && menuActions.length === 0) {
    return (
      <span className="text-secondary-text" aria-label={t('tableActions.none', { label: recordLabel })}>
        —
      </span>
    );
  }

  return (
    <div
      role="group"
      aria-label={t('tableActions.group', { label: recordLabel })}
      className="inline-flex flex-nowrap items-center justify-end gap-2 whitespace-nowrap"
    >
      {primaryControl}
      {menuActions.length > 0 && (
        <DropdownMenu.Root
          onOpenChange={(open) => {
            if (open && menuButtonRef.current) onMenuOpen?.(menuButtonRef.current);
          }}
        >
          <DropdownMenu.Trigger asChild>
            <Button
              ref={(node) => {
                menuButtonRef.current = node;
                if (triggerRef) triggerRef.current = node;
              }}
              type="button"
              size="sm"
              variant="outline"
              className="h-11 min-h-11 w-11 shrink-0 px-0 md:h-8 md:min-h-8 md:w-8 [&_svg]:size-4"
              aria-label={t('tableActions.more', { label: recordLabel })}
              title={t('tableActions.more', { label: recordLabel })}
              disabled={disabled}
            >
              <Ellipsis aria-hidden="true" />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              side="bottom"
              sideOffset={4}
              collisionPadding={8}
              className="z-50 min-w-48 max-w-[calc(100vw-1rem)] rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg outline-none"
            >
              {menuActions.map((action, index) => (
                <FragmentMenuAction key={`${action.label}-${index}`} action={action} />
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}
    </div>
  );
}

function FragmentMenuAction({ action }: { action: AdminTableMenuAction }) {
  return (
    <>
      {action.destructive && <DropdownMenu.Separator className="my-1 h-px bg-line" />}
      <DropdownMenu.Item
        onSelect={action.onSelect}
        disabled={action.disabled}
        textValue={action.label}
        className={cn(
          'flex min-h-10 cursor-default select-none items-center gap-2 rounded-sm px-3 text-sm outline-none',
          'data-[highlighted]:bg-surface-muted data-[highlighted]:text-ink data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
          action.destructive &&
            'text-error-dark data-[highlighted]:bg-surface-error data-[highlighted]:text-error-dark',
        )}
      >
        <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center">
          {action.icon}
        </span>
        <span>{action.label}</span>
      </DropdownMenu.Item>
    </>
  );
}
