import { deliveryFailureState } from '../../src/services/notifications/delivery-failure.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addCalendarDays,
  effectiveSchedule,
  reminderDefaults,
  reminderOffsets,
  zonedClock,
} from '../../src/services/notifications/reminder-calendar.js';
import { renderEmail } from '../../src/services/notifications/email.js';
import { MailService } from '../../src/services/notifications/mail.service.js';
afterEach(() => vi.unstubAllEnvs());
describe('reminder calendar', () => {
  const schedule = { time: '07:00', daysBefore: [1, 0] };
  it('uses the notification timezone and waits until the local time', () => {
    expect(zonedClock(new Date('2026-10-27T23:30:00Z'))).toEqual({
      date: '2026-10-28',
      time: '00:30',
    });
    expect(reminderOffsets('2026-10-29', new Date('2026-10-28T05:59:00Z'), schedule)).toEqual([]);
    expect(reminderOffsets('2026-10-29', new Date('2026-10-28T06:00:00Z'), schedule)).toEqual([1]);
    expect(reminderOffsets('2026-10-28', new Date('2026-10-28T06:00:00Z'), schedule)).toEqual([0]);
    expect(reminderOffsets('2026-10-27', new Date('2026-10-28T06:00:00Z'), schedule)).toEqual([]);
  });
  it('uses calendar days through spring and autumn DST transitions', () => {
    expect(addCalendarDays('2026-03-30', -1)).toBe('2026-03-29');
    expect(reminderOffsets('2026-03-30', new Date('2026-03-29T05:00:00Z'), schedule)).toEqual([1]);
    expect(reminderOffsets('2026-10-26', new Date('2026-10-25T06:00:00Z'), schedule)).toEqual([1]);
    const repeatedHour = { time: '02:30', daysBefore: [0] };
    expect(reminderOffsets('2026-10-25', new Date('2026-10-25T00:30:00Z'), repeatedHour)).toEqual([
      0,
    ]);
    expect(reminderOffsets('2026-10-25', new Date('2026-10-25T01:30:00Z'), repeatedHour)).toEqual([
      0,
    ]);
    expect(reminderOffsets('2026-03-29', new Date('2026-03-29T01:00:00Z'), repeatedHour)).toEqual([
      0,
    ]);
  });
  it('supports another timezone, custom offsets and empty days', () => {
    expect(
      reminderOffsets(
        '2026-11-01',
        new Date('2026-10-29T00:30:00Z'),
        { time: '20:00', daysBefore: [4, 3] },
        'America/New_York'
      )
    ).toEqual([4]);
    expect(
      reminderOffsets('2026-10-28', new Date('2026-10-28T08:00:00Z'), {
        time: '07:00',
        daysBefore: [],
      })
    ).toEqual([]);
  });
  it('resolves per-field DB overrides and env defaults, including explicit empty days', () => {
    expect(reminderDefaults({})).toEqual(schedule);
    const defaults = reminderDefaults({
      REMINDER_TIME: '09:45',
      REMINDER_DAYS_BEFORE: '[7,2,0,2]',
    });
    expect(defaults.daysBefore).toEqual([7, 2, 0]);
    expect(effectiveSchedule(defaults, { daysBefore: [] })).toEqual({
      time: { value: '09:45', source: 'env' },
      daysBefore: { value: [], source: 'db' },
    });
    expect(effectiveSchedule(defaults, { time: '08:30' }).time).toEqual({
      value: '08:30',
      source: 'db',
    });
    expect(() => reminderDefaults({ REMINDER_TIME: '24:00' })).toThrow();
    expect(() => reminderDefaults({ REMINDER_DAYS_BEFORE: '[-1]' })).toThrow();
  });
});
describe('localized email and configuration', () => {
  it('escapes user content and supplies localized HTML, text and absolute task links', () => {
    const email = renderEmail({
      kind: 'assigned',
      language: 'it',
      title: '<img src=x onerror="alert(1)"> & test',
      taskId: 'id',
      publicUrl: 'https://tasks.example.com',
      dueDate: '2026-10-28',
    });
    expect(email.html).not.toContain('<img src=x');
    expect(email.html).toContain('&lt;img');
    expect(email.html).toContain('https://tasks.example.com/tasks/id');
    expect(email.text).toContain('28 ottobre 2026');
    expect(email.subject).toContain('Assegnata a te');
    expect(
      renderEmail({
        kind: 'reminder',
        language: 'en',
        title: 'Task',
        taskId: 'id',
        publicUrl: 'https://example.com',
      }).subject
    ).toBe('Task due date reminder');
  });
  it('builds reminder subjects with the due offset and includes project context', () => {
    const base = { kind: 'reminder' as const, taskId: 'id', publicUrl: 'https://example.com' };
    expect(renderEmail({ ...base, language: 'it', title: 'Fix', offset: 1 }).subject).toBe(
      'Scade domani: Fix'
    );
    expect(renderEmail({ ...base, language: 'en', title: 'Fix', offset: 0 }).subject).toBe(
      'Due today: Fix'
    );
    expect(renderEmail({ ...base, language: 'en', title: 'Fix', offset: 3 }).subject).toBe(
      'Due in 3 days: Fix'
    );
    const email = renderEmail({
      ...base,
      language: 'en',
      title: 'Fix',
      offset: 1,
      projectName: 'Proj & Co',
      listName: 'Tasks',
      statusName: 'To do',
    });
    expect(email.html).toContain('Proj &amp; Co › Tasks');
    expect(email.text).toContain('Status: To do');
  });
  it.each([
    ['task_created', null, 'Nuova attività'],
    ['assigned', null, 'Assegnata a te'],
    ['reminder', 0, 'Scade oggi'],
    ['reminder', null, 'Promemoria scadenza attività'],
  ] as const)('shows the task code in the %s email with offset %s', (kind, offset, prefix) => {
    const email = renderEmail({
      kind,
      offset,
      language: 'it',
      title: 'Revisione <UI>',
      taskId: 'legacy-id',
      taskCode: 'PTS-123',
      publicUrl: 'https://tasks.example.com',
    });
    expect(email.subject).toBe(`${prefix}: [PTS-123] Revisione <UI>`);
    expect(email.html).toContain('>[PTS-123] Revisione &lt;UI&gt;</h1>');
    expect(email.text.split('\n')).toContain('[PTS-123] Revisione <UI>');
    expect(email.html).toContain('href="https://tasks.example.com/tasks/PTS-123"');
  });
  it('is disabled by default and when enabled without required configuration', () => {
    vi.stubEnv('NOTIFICATIONS_ENABLED', 'false');
    expect(new MailService().isEnabled).toBe(false);
    vi.stubEnv('NOTIFICATIONS_ENABLED', 'true');
    vi.stubEnv('SMTP_PASSWORD', '');
    const service = new MailService();
    expect(service.isEnabled).toBe(false);
    expect(service.reason).toContain('SMTP_PASSWORD');
  });
});

describe('SMTP error outcomes', () => {
  it('retries explicit rejections and pre-submission failures only', () => {
    expect(deliveryFailureState({ command: 'DATA', responseCode: 451 })).toBe('failed');
    expect(
      deliveryFailureState({ command: 'CONN', code: 'ESOCKET', originalCode: 'ECONNREFUSED' })
    ).toBe('failed');
    expect(
      deliveryFailureState({ command: 'CONN', code: 'ETIMEDOUT', timeoutType: 'CONNECT_TIMEOUT' })
    ).toBe('failed');
    expect(deliveryFailureState({ command: 'AUTH PLAIN', code: 'EAUTH' })).toBe('failed');
    expect(deliveryFailureState({ command: 'DATA', code: 'ECONNECTION' })).toBe('uncertain');
    expect(
      deliveryFailureState({ command: 'CONN', code: 'ETIMEDOUT', timeoutType: 'SOCKET_TIMEOUT' })
    ).toBe('uncertain');
    expect(
      deliveryFailureState({ command: 'CONN', code: 'ESOCKET', originalCode: 'ECONNRESET' })
    ).toBe('uncertain');
    expect(deliveryFailureState(new Error('Unknown outcome'))).toBe('uncertain');
  });
});
