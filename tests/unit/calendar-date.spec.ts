import { describe, expect, it } from 'vitest';
import {
  calendarDateForPicker,
  calendarDateFromPicker,
  formatCalendarDate,
  isCalendarDate,
} from '../../frontend/src/lib/calendar-date';

describe('calendar dates', () => {
  it('preserves stored dates and picker selections across timezones and DST', () => {
    const previous = process.env.TZ;
    try {
      for (const timezone of ['UTC', 'America/Los_Angeles', 'Europe/Rome', 'Pacific/Kiritimati']) {
        process.env.TZ = timezone;
        for (const day of ['2026-01-01', '2026-03-29', '2026-10-25', '2026-12-31']) {
          expect(calendarDateFromPicker(calendarDateForPicker(day))).toBe(day);
          expect(formatCalendarDate(day, 'en-CA')).toContain(String(Number(day.slice(8))));
          expect(isCalendarDate(day)).toBe(true);
        }
        expect(formatCalendarDate('2026-03-29', 'en-GB')).toBe('29 Mar 2026');
      }
    } finally {
      process.env.TZ = previous;
    }
  });
  it('rejects impossible dates and timestamps', () => {
    for (const day of ['2026-02-29', '2026-04-31', '2026-01-01T00:00:00Z'])
      expect(isCalendarDate(day)).toBe(false);
    expect(isCalendarDate('2028-02-29')).toBe(true);
  });
});
