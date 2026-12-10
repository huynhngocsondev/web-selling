import { Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../theme/ThemeProvider';
import { Button } from './ui/button';

export default function ThemeToggle({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('common');
  const { preference, toggleTheme } = useTheme();
  const dark = preference === 'dark';
  const Icon = dark ? Sun : Moon;
  const label = t('theme.dark');

  return (
    <Button
      type="button"
      variant="outline"
      size={compact ? 'icon' : 'default'}
      className={className}
      aria-label={t('theme.toggle')}
      aria-pressed={dark}
      title={dark ? t('theme.switchToLight') : t('theme.switchToDark')}
      onClick={toggleTheme}
    >
      <Icon aria-hidden="true" />
      {!compact && label}
    </Button>
  );
}
