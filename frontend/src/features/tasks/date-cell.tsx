import { t } from '@/lib/i18n';
import { useState } from 'react';
import { calendarDateForPicker, calendarDateFromPicker, isCalendarDate } from '@/lib/calendar-date';
import { it, enGB } from 'date-fns/locale';
import { getLocale } from '@/lib/i18n';
import { CalendarDays } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/lib/format';

export function DateCell({
  value,
  label,
  onSave,
  disabled,
}: {
  value: string | null;
  label: string;
  onSave: (value: string | null) => Promise<unknown>;
  disabled: boolean;
}) {
  const [isOpen, setOpen] = useState(false);
  const [draft, setDraft] = useState(value ?? '');
  const [error, setError] = useState('');
  const [isSaving, setSaving] = useState(false);
  const save = async (next: string | null) => {
    if (next && !isCalendarDate(next)) {
      setError(t('m182'));
      return;
    }
    if (next === value) {
      setOpen(false);
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(next);
      setOpen(false);
    } catch {
      setError(t('m174'));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Popover
      open={isOpen}
      onOpenChange={(open) => {
        if (isSaving) return;
        setOpen(open);
        if (open) {
          setDraft(value ?? '');
          setError('');
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          disabled={disabled}
          aria-label={label}
          className="text-muted-foreground hover:bg-accent hover:text-foreground flex h-8 w-full items-center gap-2 rounded px-1 text-xs"
        >
          <CalendarDays className="date-cell-icon size-3.5 shrink-0" />
          <span className="truncate whitespace-nowrap">{formatDate(value)}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-2" align="start">
        <form
          className="flex gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            void save(draft || null);
          }}
        >
          <Input
            type="date"
            aria-label={t('m056')}
            value={draft}
            disabled={isSaving}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button size="sm" type="submit" disabled={isSaving}>
            {t('m183')}{' '}
          </Button>
        </form>
        <Calendar
          labels={{
            labelPrevious: () => t('calendar.previous'),
            labelNext: () => t('calendar.next'),
            labelNav: () => t('calendar.navigation'),
            labelMonthDropdown: () => t('calendar.month'),
            labelYearDropdown: () => t('calendar.year'),
            labelDayButton: (date, modifiers) =>
              [
                new Intl.DateTimeFormat(getLocale(), { dateStyle: 'full' }).format(date),
                modifiers.today ? t('calendar.today') : '',
                modifiers.selected ? t('calendar.selected') : '',
              ]
                .filter(Boolean)
                .join(', '),
          }}
          mode="single"
          locale={getLocale() === 'it' ? it : enGB}
          selected={value ? calendarDateForPicker(value) : undefined}
          defaultMonth={value ? calendarDateForPicker(value) : undefined}
          onSelect={(date) => {
            if (date) void save(calendarDateFromPicker(date));
          }}
          disabled={isSaving}
        />
        <Button
          variant="ghost"
          className="w-full"
          size="sm"
          disabled={isSaving}
          onClick={() => void save(null)}
        >
          {t('m184')}{' '}
        </Button>
        {error && (
          <p role="alert" className="text-destructive text-xs">
            {error}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
