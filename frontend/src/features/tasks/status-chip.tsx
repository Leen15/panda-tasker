import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { colorValue, tagStyle } from '@/lib/format';
import { t } from '@/lib/i18n';
import type { Task, TaskList, TaskChanges } from '@/lib/types';

export function StatusChip({
  task,
  list,
  disabled,
  onSave,
}: {
  task: Task;
  list: TaskList;
  disabled: boolean;
  onSave: (changes: TaskChanges) => Promise<unknown>;
}) {
  const status = list.statuses.find((candidate) => candidate.id === task.statusId);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled}
          aria-label={t('m198', { v0: task.title })}
          data-testid="task-status-chip"
          className="h-6 w-fit max-w-full truncate rounded px-2 text-[11px] font-semibold uppercase hover:brightness-110"
          style={tagStyle(status?.color ?? 'slate')}
        >
          {status?.name}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {list.statuses.map((option) => (
          <DropdownMenuItem
            key={option.id}
            onSelect={() => void onSave({ statusId: option.id }).catch(() => {})}
          >
            <span
              className="size-2 rounded-full"
              style={{ background: colorValue(option.color) }}
            />
            {option.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
