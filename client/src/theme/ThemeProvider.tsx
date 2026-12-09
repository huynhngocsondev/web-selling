import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';

const storageKey = 'webselling.theme';
type ThemePreference = 'light' | 'dark';

function readPreference(): ThemePreference {
  try {
    return window.localStorage.getItem(storageKey) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

const ThemeContext = createContext<{
  preference: ThemePreference;
  toggleTheme: () => void;
} | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState(readPreference);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    root.classList.toggle('dark', preference === 'dark');
    if (themeColor) themeColor.content = getComputedStyle(root).getPropertyValue('--canvas').trim();
  }, [preference]);

  useLayoutEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setPreference(readPreference());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  function toggleTheme() {
    const next = preference === 'light' ? 'dark' : 'light';
    setPreference(next);
    try {
      window.localStorage.setItem(storageKey, next);
    } catch {
      // The current page can still use the preference when storage is unavailable.
    }
  }

  return <ThemeContext.Provider value={{ preference, toggleTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('ThemeProvider is missing.');
  return theme;
}
