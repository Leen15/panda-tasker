import { useSyncExternalStore } from 'react';
import { en } from '@/locales/en';
import { it } from '@/locales/it';

export type Locale = 'en' | 'it';
export type TranslationKey = keyof typeof en;
const STORAGE_KEY = 'panda-locale';
const stored = localStorage.getItem(STORAGE_KEY);
let locale: Locale =
  stored === 'en' || stored === 'it' ? stored : navigator.language.startsWith('it') ? 'it' : 'en';
const listeners = new Set<() => void>();
export const getLocale = () => locale;
export const intlLocale = () => (locale === 'it' ? 'it-IT' : 'en-GB');
function updateDocument() {
  document.documentElement.lang = locale;
  document.title = t('m370');
  document
    .querySelector('link[rel="manifest"]')
    ?.setAttribute('href', locale === 'it' ? '/manifest.it.webmanifest' : '/manifest.webmanifest');
}
export function setLocale(next: Locale) {
  locale = next;
  localStorage.setItem(STORAGE_KEY, next);
  updateDocument();
  listeners.forEach((listener) => listener());
}
export function useLocale() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, getLocale);
}
export function t(key: TranslationKey, values: Record<string, unknown> = {}): string {
  const text = (locale === 'it' ? it[key] : en[key]) ?? en[key];
  return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    typeof values[name] === 'number'
      ? new Intl.NumberFormat(intlLocale()).format(values[name] as number)
      : String(values[name] ?? '')
  );
}
updateDocument();
