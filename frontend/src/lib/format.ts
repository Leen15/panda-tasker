import { formatCalendarDate, isCalendarDate } from './calendar-date';
import { t, intlLocale, type TranslationKey } from './i18n';
import type { CustomField } from './types';

const decimalFormatters = new Map<string, Intl.NumberFormat>();
const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const countFormatters = new Map<string, Intl.NumberFormat>();
const currencySymbols = new Map<string, string | undefined>();

export function currencySymbol(currency: string) {
  const key = `${intlLocale()}:${currency}`;
  if (!currencySymbols.has(key))
    currencySymbols.set(
      key,
      new Intl.NumberFormat(intlLocale(), { style: 'currency', currency })
        .formatToParts(0)
        .find((part) => part.type === 'currency')?.value
    );
  return currencySymbols.get(key);
}

// Modern Intl accepts decimal strings without first rounding through a JS number.
export function formatDecimal(value: string | null | undefined, field?: CustomField): string {
  if (value == null) return '—';
  const currency = field?.config.currency;
  const precision = field?.config.precision ?? (currency ? 2 : 6);
  const key = `${intlLocale()}:${currency ?? ''}:${precision}`;
  let formatter = decimalFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(intlLocale(), {
      ...(currency ? { style: 'currency', currency } : {}),
      maximumFractionDigits: precision,
      minimumFractionDigits: currency ? precision : 0,
    });
    decimalFormatters.set(key, formatter);
  }
  return (formatter.format as unknown as (value: string) => string)(value);
}
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const locale = intlLocale();
  if (isCalendarDate(value)) return formatCalendarDate(value, locale);
  let formatter = dateFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    dateFormatters.set(locale, formatter);
  }
  return formatter.format(new Date(value));
}
export function byPosition<T extends { position: string; id: string }>(a: T, b: T) {
  return a.position < b.position ? -1 : a.position > b.position ? 1 : a.id.localeCompare(b.id);
}
export const COLORS = [
  'slate',
  'red',
  'orange',
  'amber',
  'green',
  'teal',
  'blue',
  'indigo',
  'violet',
  'pink',
];
const EXTRA_PROJECT_COLORS = {
  charcoal: '#485467',
  brown: '#9e6d4e',
  coral: '#f58e83',
  yellow: '#ead24b',
  lime: '#9ac748',
  forest: '#257050',
  cyan: '#20c2cf',
  sky: '#7ac9f2',
  navy: '#36559d',
  plum: '#78477f',
};
export const PROJECT_COLORS = [...COLORS, ...Object.keys(EXTRA_PROJECT_COLORS)];

export function colorValue(color: string) {
  const palette: Record<string, string> = {
    slate: '#8792a2',
    red: '#ef6464',
    orange: '#e78b44',
    amber: '#d3a42c',
    green: '#45a77a',
    teal: '#34a8a1',
    blue: '#538fe4',
    indigo: '#8072e6',
    violet: '#a16ae0',
    pink: '#db6eac',
    ...EXTRA_PROJECT_COLORS,
  };
  return palette[color] ?? (/^#[\da-f]{3,8}$/i.test(color) ? color : palette.slate);
}
export const BUILTIN_LABELS = {
  get title() {
    return t('m014');
  },
  get status() {
    return t('m015');
  },
  get tags() {
    return t('m016');
  },
  get start_date() {
    return t('m017');
  },
  get due_date() {
    return t('m018');
  },
  get created_at() {
    return t('m019');
  },
  get updated_at() {
    return t('m020');
  },
};

export function tagStyle(color: string) {
  const background = colorValue(color);
  const hex = background.slice(1);
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((c) => c + c)
          .join('')
      : hex;
  const channels = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return { background, color: luminance > 0.179 ? '#101010' : '#ffffff' };
}

export function formatCount(value: number) {
  const locale = intlLocale();
  let formatter = countFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale);
    countFormatters.set(locale, formatter);
  }
  return formatter.format(value);
}

const COLOR_LABELS: Record<string, TranslationKey> = {
  slate: 'color.slate',
  red: 'color.red',
  orange: 'color.orange',
  amber: 'color.amber',
  green: 'color.green',
  teal: 'color.teal',
  blue: 'color.blue',
  indigo: 'color.indigo',
  violet: 'color.violet',
  pink: 'color.pink',
  charcoal: 'color.charcoal',
  brown: 'color.brown',
  coral: 'color.coral',
  yellow: 'color.yellow',
  lime: 'color.lime',
  forest: 'color.forest',
  cyan: 'color.cyan',
  sky: 'color.sky',
  navy: 'color.navy',
  plum: 'color.plum',
};
export function colorLabel(color: string) {
  return COLOR_LABELS[color] ? t(COLOR_LABELS[color]) : color;
}

export function formatTaskCount(count: number) {
  return t(
    new Intl.PluralRules(intlLocale()).select(count) === 'one' ? 'taskCountOne' : 'taskCountOther',
    { count }
  );
}
