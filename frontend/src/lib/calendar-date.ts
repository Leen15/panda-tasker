// Calendar dates have no timezone. Use UTC only for validation/formatting and
// local noon when adapting them to calendar widgets that require a Date.
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function calendarDateForPicker(value: string): Date {
  return new Date(`${value}T12:00:00`);
}

export function calendarDateFromPicker(value: Date): string {
  return `${String(value.getFullYear()).padStart(4, '0')}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

const calendarFormatters = new Map<string, Intl.DateTimeFormat>();

export function formatCalendarDate(value: string, locale: string): string {
  let formatter = calendarFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
    calendarFormatters.set(locale, formatter);
  }
  return formatter.format(new Date(`${value}T12:00:00Z`));
}
