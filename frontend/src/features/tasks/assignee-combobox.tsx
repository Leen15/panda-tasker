import { UserAvatar } from '../users/user-avatar';
import { formatCount } from '@/lib/format';
import { t } from '@/lib/i18n';
import { errorMessage } from '@/lib/error-message';
import { useState } from 'react';
import { Check, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Command,
  CommandInput,
  CommandList,
  CommandItem,
  CommandEmpty,
} from '@/components/ui/command';
import { useMembers } from '../users/queries';
import type { Task, TaskChanges } from '@/lib/types';
export function AssigneeCombobox({
  task,
  projectId,
  disabled,
  onSave,
  compact = false,
  showNames = false,
}: {
  compact?: boolean;
  showNames?: boolean;
  task: Task;
  projectId: string;
  disabled?: boolean;
  onSave: (changes: TaskChanges) => Promise<unknown>;
}) {
  const members = useMembers(projectId);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const chosen = members.data?.filter((u) => task.assigneeIds.includes(u.id)) ?? [];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled}
          className={`max-w-full gap-1 px-1 ${showNames ? 'h-auto min-h-8 w-full justify-start whitespace-normal py-1' : ''}`}
          aria-label={t('m175', { v0: task.title })}
        >
          <span className={showNames ? 'flex flex-wrap gap-2 text-left' : 'flex -space-x-1'}>
            {(showNames ? chosen : chosen.slice(0, compact ? 2 : 3)).map((u) => (
              <span key={u.id} className="flex min-w-0 items-center gap-1.5">
                <UserAvatar userId={u.id} name={u.name} className="border-2 border-background" />
                {showNames && <span className="break-words text-xs">{u.name}</span>}
              </span>
            ))}
          </span>
          {!chosen.length && (
            <>
              <Users className="size-3.5" />
              {!compact && <span className="text-xs text-muted-foreground">{t('m176')}</span>}
            </>
          )}
          {!showNames && chosen.length > (compact ? 2 : 3) && (
            <span>
              {t('m177')}
              {formatCount(chosen.length - (compact ? 2 : 3))}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 max-w-[calc(100vw-2rem)] p-0" align="start">
        <Command>
          <CommandInput placeholder={t('m178')} />
          <CommandList>
            <CommandEmpty>{t('m179')}</CommandEmpty>
            {members.data?.map((u) => (
              <CommandItem
                key={u.id}
                value={`${u.name} ${u.email}`}
                disabled={disabled}
                onSelect={() => {
                  setError('');
                  void onSave({
                    assigneeIds: task.assigneeIds.includes(u.id)
                      ? task.assigneeIds.filter((id) => id !== u.id)
                      : [...task.assigneeIds, u.id],
                  }).catch((error: Error) => setError(errorMessage(error)));
                }}
              >
                <Check className={`size-4 ${task.assigneeIds.includes(u.id) ? '' : 'opacity-0'}`} />
                <UserAvatar userId={u.id} name={u.name} />
                <span className="min-w-0">
                  <span className="block truncate">{u.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{u.email}</span>
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
        {members.isError && (
          <p role="alert" className="p-3">
            <button onClick={() => void members.refetch()}>{t('m181')}</button>
          </p>
        )}
        {error && (
          <p role="alert" className="p-3 text-destructive">
            {error}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
