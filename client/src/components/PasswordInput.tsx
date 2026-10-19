import { useState, type ComponentProps } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';
import { Input } from './ui/input';

type PasswordInputProps = Omit<ComponentProps<typeof Input>, 'type'>;

export default function PasswordInput({ className, id, ...props }: PasswordInputProps) {
  const [isVisible, setIsVisible] = useState(false);

  return (
    <div className="relative w-full">
      <Input
        {...props}
        id={id}
        type={isVisible ? 'text' : 'password'}
        className={cn('h-12 pr-12 text-base', className)}
      />
      <Button
        className="absolute right-1 top-1/2 h-11 min-h-11 w-11 -translate-y-1/2 border border-line-hover bg-surface p-0 text-forest hover:border-forest hover:bg-surface-muted"
        type="button"
        variant="ghost"
        size="icon"
        aria-label={isVisible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
        title={isVisible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
        aria-pressed={isVisible}
        aria-controls={id}
        onClick={() => setIsVisible((visible) => !visible)}
      >
        {isVisible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </Button>
    </div>
  );
}
