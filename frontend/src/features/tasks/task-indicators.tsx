import { AlignLeft, Paperclip } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { t } from '@/lib/i18n';
import { formatCount } from '@/lib/format';
import type { Task } from '@/lib/types';

export function TaskIndicators({ task }: { task: Task }) {
  if (!task.hasDescription && !task.attachmentCount) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 self-center text-muted-foreground">
      {task.hasDescription && (
        <Popover>
          <Tooltip>
            <TooltipTrigger asChild>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label={t('descriptionPreview', { title: task.title })}
                  className="flex size-5 items-center justify-center rounded hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <AlignLeft className="size-3" />
                </button>
              </PopoverTrigger>
            </TooltipTrigger>
            <TooltipContent className="max-w-72 break-words">
              {task.descriptionPreview}
            </TooltipContent>
          </Tooltip>
          <PopoverContent className="max-w-72 break-words p-3 text-xs" side="top">
            {task.descriptionPreview}
          </PopoverContent>
        </Popover>
      )}
      {task.attachmentCount > 0 && (
        <span
          className="inline-flex items-center gap-0.5 text-[10px]"
          aria-label={t('taskAttachmentsCount', { count: task.attachmentCount })}
          title={t('taskAttachmentsCount', { count: task.attachmentCount })}
        >
          <Paperclip aria-hidden className="size-3" />
          {formatCount(task.attachmentCount)}
        </span>
      )}
    </span>
  );
}
