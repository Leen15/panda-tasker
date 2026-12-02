import { formatCount } from '@/lib/format';
import { t } from '@/lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, Settings, Tags, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Command,
  CommandInput,
  CommandList,
  CommandItem,
  CommandGroup,
  CommandEmpty,
} from '@/components/ui/command';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { keys } from '@/lib/query-client';
import { tagStyle } from '@/lib/format';
import type { Tag, Task } from '@/lib/types';
import { TagManager } from './tag-manager';
import { useTaskActions } from './queries';

export function TagCombobox({
  task,
  projectId,
  tags,
  disabled = false,
  compact = false,
}: {
  task: Task;
  projectId: string;
  tags: Tag[];
  disabled?: boolean;
  compact?: boolean;
}) {
  const [isOpen, setOpen] = useState(false);
  const [manager, setManager] = useState<{ tagId?: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const measurements = useRef<HTMLDivElement>(null);
  const [visibleCount, setVisibleCount] = useState(0);
  const selected = task.tagIds.flatMap((id) => tags.find((tag) => tag.id === id) ?? []);
  const selectedKey = selected.map((tag) => `${tag.id}:${tag.name}`).join('|');
  useEffect(() => {
    if (!compact || !root.current?.parentElement) return;
    const parent = root.current.parentElement;
    const measure = () => {
      const budget = Math.min(260, parent.clientWidth * 0.45);
      const widths = Array.from(measurements.current?.children ?? []).map(
        (element) => element.getBoundingClientRect().width + 4
      );
      let used = 24;
      let count = 0;
      for (const width of widths) {
        if (used + width + (count < widths.length - 1 ? 28 : 0) > budget) break;
        used += width;
        count++;
      }
      setVisibleCount(count);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    if (measurements.current) observer.observe(measurements.current);
    measure();
    return () => observer.disconnect();
  }, [compact, selectedKey]);
  const manage = (tagId?: string) => {
    setOpen(false);
    setManager({ tagId });
  };
  const [search, setSearch] = useState('');
  const color = 'blue';
  const [error, setError] = useState('');
  const client = useQueryClient();
  const change = useTaskActions(task.listId);
  const create = useMutation({
    mutationFn: async () => {
      const tag = await api.createTag(projectId, search.trim(), color);
      await client.cancelQueries({ queryKey: keys.tags(projectId) });
      client.setQueryData<Tag[]>(keys.tags(projectId), (previous = tags) => [
        ...previous.filter((item) => item.id !== tag.id),
        tag,
      ]);
      await change.mutateAsync({ type: 'tags', id: task.id, add: [tag.id] });
      setSearch('');
    },
  });
  const isSaving = create.isPending || change.isPending;
  const normalized = search.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  const exact = tags.find((tag) => tag.name.toLocaleLowerCase() === normalized);
  const toggle = async (id: string, remove = task.tagIds.includes(id)) => {
    setError('');
    try {
      await change.mutateAsync({
        type: 'tags',
        id: task.id,
        ...(remove ? { remove: [id] } : { add: [id] }),
      });
    } catch {
      setError(t('m250'));
    }
  };
  return (
    <div
      ref={root}
      className={
        compact
          ? 'inline-tags relative flex min-w-0 shrink-0 items-center'
          : 'flex min-w-0 flex-wrap items-center gap-1'
      }
    >
      {compact && (
        <div
          ref={measurements}
          aria-hidden
          className="pointer-events-none invisible absolute flex w-max gap-1"
        >
          {selected.map((tag) => (
            <span key={tag.id} className="tag-pill">
              {tag.name}
            </span>
          ))}
        </div>
      )}
      <Popover open={isOpen} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className={
              compact
                ? 'h-7 w-auto max-w-full gap-1 px-0.5 hover:bg-accent/50'
                : 'h-auto min-h-7 w-auto flex-wrap gap-1 px-0.5'
            }
            aria-label={t('m251', { v0: task.title })}
            disabled={disabled || isSaving}
          >
            {selected.length || compact ? (
              <>
                {selected.slice(0, compact ? visibleCount : selected.length).map((tag) => (
                  <span key={tag.id} className="tag-pill" style={tagStyle(tag.color)}>
                    {tag.name}
                  </span>
                ))}
                {compact && selected.length > visibleCount && (
                  <span className="rounded-full bg-muted px-1 text-[10px] text-muted-foreground">
                    {t('m177')}
                    {formatCount(selected.length - visibleCount)}
                  </span>
                )}
                <Plus className="size-3 shrink-0 opacity-0 group-hover/title:opacity-100 group-hover/row:opacity-100 group-focus-within/title:opacity-100" />
              </>
            ) : (
              <Tags className="size-3.5" />
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-72 p-0"
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }}
        >
          <div className="flex flex-wrap gap-1 border-b p-3" data-testid="selected-tags">
            {selected.map((tag) => (
              <span
                key={tag.id}
                className="tag-pill gap-1"
                style={tagStyle(tag.color)}
                title={tag.name}
              >
                <span className="truncate">{tag.name}</span>
                <button
                  className="shrink-0"
                  aria-label={t('m252', { v0: tag.name })}
                  disabled={disabled || isSaving}
                  onClick={() => void toggle(tag.id, true)}
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
          <Command shouldFilter={false}>
            <CommandInput
              placeholder={t('m253')}
              aria-label={t('m254')}
              value={search}
              maxLength={100}
              readOnly={isSaving}
              onValueChange={setSearch}
              onKeyDown={(event) => {
                if (event.key === 'Backspace' && !search && selected.length && !isSaving) {
                  event.preventDefault();
                  void toggle(selected[selected.length - 1].id, true);
                }
              }}
            />
            <CommandList>
              <CommandEmpty>{t('m255')}</CommandEmpty>
              <div className="flex items-center justify-between px-3 py-1 text-xs text-muted-foreground">
                <span>{t('m256')}</span>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('m257')}
                  onClick={() => manage()}
                >
                  <Settings />
                </Button>
              </div>
              <CommandGroup>
                {normalized && !exact && (
                  <CommandItem
                    value="create"
                    disabled={isSaving}
                    onSelect={() => void create.mutateAsync().catch(() => setError(t('m258')))}
                  >
                    <Plus />
                    {t('m259')}
                    {search.trim()}
                    {t('m260')}{' '}
                  </CommandItem>
                )}
                {tags
                  .filter((tag) => tag.name.toLocaleLowerCase().includes(normalized))
                  .sort((a, b) => Number(b.id === exact?.id) - Number(a.id === exact?.id))
                  .map((tag) => (
                    <div key={tag.id} className="flex items-center">
                      <CommandItem
                        className="min-w-0 flex-1"
                        value={tag.id}
                        disabled={isSaving}
                        onSelect={() => void toggle(tag.id)}
                      >
                        <span className="tag-pill" style={tagStyle(tag.color)}>
                          {tag.name}
                        </span>
                        {task.tagIds.includes(tag.id) && <Check className="ml-auto size-3.5" />}
                      </CommandItem>
                    </div>
                  ))}
              </CommandGroup>
              <CommandGroup>
                <CommandItem value="manage-tags" onSelect={() => manage()}>
                  <Settings />
                  {t('m257')}{' '}
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
          {error && (
            <p role="alert" className="p-2 text-xs text-destructive">
              {error}
            </p>
          )}
        </PopoverContent>
      </Popover>
      {manager && (
        <TagManager
          projectId={projectId}
          initialTagId={manager.tagId}
          onClose={() => setManager(null)}
        />
      )}
      {isSaving && (
        <span role="status" className="text-[10px] text-muted-foreground">
          {t('m050')}{' '}
        </span>
      )}
      {error && !isOpen && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}
