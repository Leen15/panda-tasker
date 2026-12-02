import { useState } from 'react';
import { SettingsHeader } from '../shared/settings-header';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { t } from '@/lib/i18n';
import { errorMessage } from '@/lib/error-message';
import type { NotificationPreferences, SystemSettings } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { CompactSelect } from '../shared/compact-select';
import { Loading, QueryError } from '../shared/feedback';
import { useContext, NOTIFICATION_KEY } from './queries';
function PreferencesForm({ initial }: { initial: NotificationPreferences }) {
  const [mode, setMode] = useState(initial.taskEmailMode);
  const [reminders, setReminders] = useState(initial.dueReminders);
  const client = useQueryClient();
  const save = useMutation({
    scope: { id: 'notification-preferences' },
    mutationFn: () =>
      api.saveNotificationPreferences({ taskEmailMode: mode, dueReminders: reminders }),
    onSuccess: (data) => {
      client.setQueryData(NOTIFICATION_KEY, data);
      void client.invalidateQueries({ queryKey: ['users'] });
    },
  });
  return (
    <form
      className="max-w-xl space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (save.isPending) return;
        save.mutate();
      }}
    >
      <div className="space-y-2">
        <label htmlFor="task-emails" className="text-sm font-medium">
          {t('taskEmails')}
        </label>
        <CompactSelect
          id="task-emails"
          value={mode}
          disabled={save.isPending}
          onChange={(event) => {
            setMode(event.target.value as NotificationPreferences['taskEmailMode']);
            save.reset();
          }}
        >
          <option value="off">{t('emailOff')}</option>
          <option value="assigned">{t('emailAssigned')}</option>
          <option value="all">{t('emailAll')}</option>
        </CompactSelect>
      </div>
      <label className="flex items-center gap-3 text-sm">
        <Checkbox
          checked={reminders}
          disabled={save.isPending}
          onCheckedChange={(value) => {
            setReminders(value === true);
            save.reset();
          }}
        />
        {t('dueReminders')}
      </label>
      <p className="text-sm text-muted-foreground">{t('reminderDescription')}</p>
      <Button disabled={save.isPending} type="submit">
        {t(save.isPending ? 'notificationSaving' : 'notificationSave')}
      </Button>
      {save.isSuccess && <p role="status">{t('notificationSaved')}</p>}
      {save.isError && (
        <p role="alert" className="text-destructive">
          {errorMessage(save.error)}
        </p>
      )}
    </form>
  );
}
export function NotificationSettingsPage() {
  const query = useQuery({ queryKey: NOTIFICATION_KEY, queryFn: api.notificationPreferences });
  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 p-5 md:p-10">
      <SettingsHeader title={t('notifications')} />
      <p className="text-muted-foreground">{t('notificationDescription')}</p>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <QueryError retry={query.refetch} />
      ) : (
        <PreferencesForm initial={query.data} />
      )}
    </main>
  );
}
function ScheduleForm({ initial }: { initial: SystemSettings }) {
  const [time, setTime] = useState(initial.time.value);
  const [days, setDays] = useState(initial.daysBefore.value.join(', '));
  const [isInvalid, setIsInvalid] = useState(false);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: api.saveSystemSettings,
    onSuccess: (data) => {
      client.setQueryData(['system-settings'], data);
      setTime(data.time.value);
      setDays(data.daysBefore.value.join(', '));
    },
  });
  const source = (value: 'env' | 'db') =>
    t(value === 'env' ? 'settingsSourceEnv' : 'settingsSourceDb');
  return (
    <form
      className="max-w-xl space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (save.isPending) return;
        const offsets = days.trim() ? days.split(',').map((value) => value.trim()) : [];
        const invalid =
          offsets.some((value) => !/^\d+$/.test(value) || Number(value) > 365) ||
          offsets.length > 366;
        setIsInvalid(invalid);
        if (invalid) return;
        save.mutate({ time, daysBefore: offsets.map(Number) });
      }}
    >
      <p className="text-sm text-muted-foreground">
        {t('systemDescription', { timezone: initial.timezone })}
      </p>
      <div className="space-y-2">
        <label htmlFor="reminder-time">{t('reminderTime')}</label>
        <Input
          id="reminder-time"
          type="time"
          required
          value={time}
          disabled={save.isPending}
          onChange={(event) => {
            setTime(event.target.value);
            save.reset();
          }}
        />
        <p className="text-xs text-muted-foreground">
          {initial.time.value} · {source(initial.time.source)}
        </p>
      </div>
      <div className="space-y-2">
        <label htmlFor="reminder-days">{t('reminderDays')}</label>
        <Input
          id="reminder-days"
          value={days}
          disabled={save.isPending}
          onChange={(event) => {
            setDays(event.target.value);
            setIsInvalid(false);
            save.reset();
          }}
        />
        <p className="text-xs text-muted-foreground">
          [{initial.daysBefore.value.join(', ')}] · {source(initial.daysBefore.source)}
        </p>
        <p className="text-xs text-muted-foreground">{t('reminderDaysHelp')}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={save.isPending}>
          {t('notificationSave')}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={save.isPending}
          onClick={() => {
            setIsInvalid(false);
            save.mutate({ time: null, daysBefore: null });
          }}
        >
          {t('settingsReset')}
        </Button>
      </div>
      {isInvalid && <p role="alert">{t('invalidReminderDays')}</p>}
      {save.isSuccess && <p role="status">{t('notificationSaved')}</p>}
      {save.isError && <p role="alert">{errorMessage(save.error)}</p>}
    </form>
  );
}
export function SystemSettingsPage() {
  const context = useContext();
  const query = useQuery({
    queryKey: ['system-settings'],
    queryFn: api.systemSettings,
    enabled: context.data?.isAdmin === true,
  });
  if (!context.data?.isAdmin) return <main className="p-6">{t('m356')}</main>;
  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 p-5 md:p-10">
      <SettingsHeader title={t('systemSettings')} isSystem />
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <QueryError retry={query.refetch} />
      ) : (
        <ScheduleForm initial={query.data} />
      )}
    </main>
  );
}
