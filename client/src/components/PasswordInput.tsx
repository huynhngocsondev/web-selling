import { useState, type ComponentProps } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';
import { Input } from './ui/input';

type PasswordInputProps = Omit<ComponentProps<typeof Input>, 'type'>;

export default function PasswordInput({ className, id, ...props }: PasswordInputProps) {
  const { t } = useTranslation('common');
  const [isVisible, setIsVisible] = useState(false);
  const visibilityLabel = t(isVisible ? 'password.hide' : 'password.show');

  return (
    <div className="relative w-full">
      <Input
        {...props}
        id={id}
        type={isVisible ? 'text' : 'password'}
        className={cn('h-12 pr-14 text-base', className)}
      />
      <Button
        className="absolute inset-y-0 right-1 my-auto size-11 border-transparent bg-transparent p-0 text-secondary-text hover:border-transparent hover:bg-transparent hover:text-forest active:border-transparent active:not-aria-[haspopup]:bg-transparent! active:not-aria-[haspopup]:shadow-none! motion-safe:active:not-aria-[haspopup]:translate-y-0! aria-pressed:border-transparent aria-pressed:bg-transparent aria-pressed:text-forest focus-visible:border-transparent focus-visible:bg-transparent focus-visible:ring-2 focus-visible:ring-forest disabled:border-transparent disabled:bg-transparent"
        type="button"
        variant="ghost"
        size="icon"
        disabled={props.disabled}
        aria-label={visibilityLabel}
        title={visibilityLabel}
        aria-pressed={isVisible}
        aria-controls={id}
        onClick={() => setIsVisible((visible) => !visible)}
      >
        {isVisible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </Button>
    </div>
  );
}
