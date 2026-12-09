import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { resources } from './resources';

export const LANGUAGE_STORAGE_KEY = 'webselling.language';
export const supportedLanguages = ['vi', 'en'] as const;
export type AppLanguage = (typeof supportedLanguages)[number];
export const defaultLanguage: AppLanguage = 'vi';

const isLanguage = (value: string | null | undefined): value is AppLanguage =>
  value === 'vi' || value === 'en';

export function detectInitialLanguage(): AppLanguage {
  if (typeof window === 'undefined') return defaultLanguage;
  try {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (isLanguage(stored)) return stored;
  } catch {
    // ignore storage access errors
  }
  return defaultLanguage;
}

export function persistLanguage(language: AppLanguage): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // ignore storage access errors
  }
}

export function applyDocumentLanguage(language: string): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = language;
  document.title = i18n.t('common:documentTitle', { lng: language });
  const description = document.querySelector('meta[name="description"]');
  description?.setAttribute('content', i18n.t('common:documentDescription', { lng: language }));
}

const initialLanguage = detectInitialLanguage();

void i18n.use(initReactI18next).init({
  resources,
  lng: initialLanguage,
  fallbackLng: defaultLanguage,
  supportedLngs: [...supportedLanguages],
  defaultNS: 'common',
  ns: Object.keys(resources.vi),
  interpolation: { escapeValue: false },
  returnNull: false,
});

applyDocumentLanguage(initialLanguage);

i18n.on('languageChanged', (language) => {
  const next = isLanguage(language) ? language : defaultLanguage;
  persistLanguage(next);
  applyDocumentLanguage(next);
});

export default i18n;
