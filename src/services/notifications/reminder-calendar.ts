export type ReminderSchedule = { time: string; daysBefore: number[] };
export function zonedClock(now: Date, timezone = 'Europe/Rome') {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const value = (name: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === name)!.value;
  return {
    date: `${value('year')}-${value('month')}-${value('day')}`,
    time: `${value('hour')}:${value('minute')}`,
  };
}
export function addCalendarDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export function reminderOffsets(
  dueDate: string,
  now: Date,
  schedule: ReminderSchedule,
  timezone = 'Europe/Rome'
): number[] {
  const clock = zonedClock(now, timezone);
  if (clock.time < schedule.time) return [];
  return schedule.daysBefore.filter((offset) => addCalendarDays(dueDate, -offset) === clock.date);
}
export function reminderDefaults(env: NodeJS.ProcessEnv = process.env): ReminderSchedule {
  const time = env.REMINDER_TIME ?? '07:00';
  const raw = env.REMINDER_DAYS_BEFORE ?? '[1,0]';
  const days: unknown = JSON.parse(raw);
  if (
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
    !Array.isArray(days) ||
    days.length > 366 ||
    days.some((d) => !Number.isInteger(d) || d < 0 || d > 365)
  )
    throw new Error('Invalid reminder schedule configuration');
  return { time, daysBefore: [...new Set(days as number[])] };
}
export function effectiveSchedule(defaults: ReminderSchedule, override: Partial<ReminderSchedule>) {
  return {
    time: {
      value: override.time ?? defaults.time,
      source: override.time === undefined ? 'env' : 'db',
    },
    daysBefore: {
      value: override.daysBefore ?? defaults.daysBefore,
      source: override.daysBefore === undefined ? 'env' : 'db',
    },
  };
}
