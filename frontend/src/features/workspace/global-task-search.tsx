import { useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  CornerDownLeft,
  Search,
  SquareCheck,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { api } from '@/lib/api';
import { tagStyle } from '@/lib/format';
import { t } from '@/lib/i18n';
import { keys } from '@/lib/query-client';
import type { TaskSearchResult } from '@/lib/types';
import { Loading, QueryError } from '../shared/feedback';

const sourceLabels = {
  title: 'taskSearchMatchTitle',
  description: 'taskSearchMatchDescription',
  comment: 'taskSearchMatchComment',
} as const;

function Highlight({ excerpt }: { excerpt: TaskSearchResult['match']['excerpt'] }) {
  return (
    <>
      {excerpt.before}
      <mark className="rounded-sm bg-amber-200/75 text-foreground dark:bg-amber-700/50">
        {excerpt.text}
      </mark>
      {excerpt.after}
    </>
  );
}

function SearchPreview({ task }: { task: TaskSearchResult }) {
  return (
    <aside
      aria-label={t('taskSearchPreview')}
      className="hidden min-h-0 overflow-y-auto border-l bg-muted/35 px-5 py-5 sm:block"
    >
      <p className="mb-2 text-xs font-medium text-muted-foreground">{t('taskSearchPreview')}</p>
      <h3 className="break-words text-lg leading-snug font-semibold">{task.title}</h3>
      <p className="mt-1 break-words text-xs text-muted-foreground">
        {task.projectName} <span aria-hidden="true">›</span> {task.listName}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Badge style={tagStyle(task.status.color)}>{task.status.name}</Badge>
        {task.archived && <Badge variant="outline">{t('taskSearchArchived')}</Badge>}
      </div>
      {task.match.source !== 'title' && (
        <section className="mt-5 border-t pt-4">
          <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">
            {t(sourceLabels[task.match.source])}
          </h4>
          <p className="break-words text-sm/relaxed">
            <Highlight excerpt={task.match.excerpt} />
          </p>
        </section>
      )}
      {task.descriptionPreview && task.match.source !== 'description' && (
        <section className="mt-5 border-t pt-4">
          <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">
            {t('taskSearchMatchDescription')}
          </h4>
          <p className="break-words text-sm/relaxed">{task.descriptionPreview}</p>
        </section>
      )}
    </aside>
  );
}

export function GlobalTaskSearch({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const locationKey = useRouterState({
    select: (state) => state.location.state.__TSR_key ?? state.location.href,
  });
  const [origin, setOrigin] = useState<string>();
  const [draft, setDraft] = useState('');
  const [debounced, setDebounced] = useState('');
  const [selectedId, setSelectedId] = useState<string>();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const scrollTop = useRef(0);
  const returnFocus = useRef<string>(null);
  const listId = useId();
  const open = origin === locationKey;
  const term = draft.trim();
  const canSearch = [...term].length >= 2;
  const settled = canSearch && term === debounced;
  const search = useInfiniteQuery({
    queryKey: [...keys.taskSearch, userId, debounced],
    queryFn: ({ pageParam, signal }) => api.searchTasks(debounced, pageParam, signal),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextOffset ?? undefined,
    enabled: open && settled,
    staleTime: 0,
  });
  const results = settled ? (search.data?.pages.flatMap((page) => page.results) ?? []) : [];
  const selected = results.find((result) => result.id === selectedId) ?? results[0];
  const optionId = (id: string) => `${listId}-${id}`;
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(term), 220);
    return () => window.clearTimeout(timer);
  }, [term]);

  useEffect(() => {
    function onShortcut(event: globalThis.KeyboardEvent) {
      if ((!event.metaKey && !event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      if (!open && document.querySelector('[data-slot="dialog-content"][data-state="open"]'))
        return;
      event.preventDefault();
      if (open) inputRef.current?.focus();
      else setOrigin(locationKey);
    }
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [locationKey, open]);

  function openTask(task: TaskSearchResult) {
    setSelectedId(task.id);
    scrollTop.current = listRef.current?.scrollTop ?? 0;
    returnFocus.current = task.id;
    void navigate({
      to: '/tasks/$taskId',
      params: { taskId: task.id },
      state: { taskSearchOrigin: locationKey },
    });
  }

  function onResultKeys(event: KeyboardEvent) {
    const fromInput = event.target === inputRef.current;
    if ((!fromInput && (event.target as HTMLElement).role !== 'option') || !selected) return;
    if (event.key === 'Enter' && fromInput && !event.nativeEvent.isComposing) {
      event.preventDefault();
      openTask(selected);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const current = results.indexOf(selected);
      const offset = event.key === 'ArrowDown' ? 1 : -1;
      const next = results[Math.min(Math.max(current + offset, 0), results.length - 1)];
      setSelectedId(next.id);
      const row = document.getElementById(optionId(next.id));
      row?.scrollIntoView({ block: 'nearest' });
      if (!fromInput) row?.focus({ preventScroll: true });
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) scrollTop.current = listRef.current?.scrollTop ?? 0;
        setOrigin(next ? locationKey : undefined);
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label={t('taskSearchLabel')}
          aria-keyshortcuts="Control+K Meta+K"
          className="h-9 min-w-0 flex-1 justify-start gap-2 border-input bg-muted/25 px-2.5 font-normal text-muted-foreground sm:max-w-sm"
        >
          <Search />
          <span className="min-w-0 flex-1 truncate text-left">{t('taskSearchLabel')}</span>
          <Kbd className="hidden sm:inline-flex">{shortcut}</Kbd>
        </Button>
      </DialogTrigger>
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] max-w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden p-0 sm:w-[min(54rem,calc(100%-3rem))] sm:max-w-none [&>[data-slot=dialog-close]]:top-3.5"
        onKeyDown={onResultKeys}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (listRef.current) listRef.current.scrollTop = scrollTop.current;
          const previous = returnFocus.current;
          returnFocus.current = null;
          const row = previous && document.getElementById(optionId(previous));
          (row || inputRef.current)?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(event) => {
          if (returnFocus.current) event.preventDefault();
        }}
      >
        <DialogTitle className="sr-only">{t('taskSearchLabel')}</DialogTitle>
        <DialogDescription className="sr-only">{t('taskSearchHelp')}</DialogDescription>
        <div className="relative shrink-0 border-b py-3 pr-12 pl-3 sm:pl-4">
          <Search className="pointer-events-none absolute top-1/2 left-6 size-4 -translate-y-1/2 text-muted-foreground sm:left-7" />
          <Input
            ref={inputRef}
            className="h-9 bg-background pl-9"
            role="combobox"
            aria-label={t('taskSearchLabel')}
            aria-autocomplete="list"
            aria-expanded
            aria-controls={listId}
            aria-activedescendant={selected && optionId(selected.id)}
            autoComplete="off"
            placeholder={t('taskSearchPlaceholder')}
            maxLength={200}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setSelectedId(undefined);
              scrollTop.current = 0;
              if (listRef.current) listRef.current.scrollTop = 0;
            }}
          />
        </div>
        <div className="grid min-h-0 flex-1 sm:h-[24rem] sm:flex-initial sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="flex min-h-0 min-w-0 flex-col">
            <div className="flex shrink-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-4 py-2.5 text-xs">
              <span aria-live="polite" className="font-medium">
                {results.length > 0 && t('taskSearchResultCount', { count: results.length })}
              </span>
              <span className="text-muted-foreground">{t('taskSearchScope')}</span>
            </div>
            <div ref={listRef} className="min-h-0 overflow-y-auto overscroll-contain px-2 pb-2">
              <div
                id={listId}
                role="listbox"
                aria-label={t('taskSearchResults')}
                className="space-y-0.5"
              >
                {results.map((task) => (
                  <button
                    key={task.id}
                    id={optionId(task.id)}
                    type="button"
                    role="option"
                    aria-selected={task.id === selected?.id}
                    tabIndex={-1}
                    className="grid w-full grid-cols-[1rem_minmax(0,1fr)_1rem] items-start gap-2 rounded-md p-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/60 aria-selected:bg-accent aria-selected:text-accent-foreground"
                    onMouseEnter={() => setSelectedId(task.id)}
                    onFocus={() => setSelectedId(task.id)}
                    onClick={() => openTask(task)}
                  >
                    <SquareCheck aria-hidden className="mt-0.5 size-4 text-muted-foreground" />
                    <span className="min-w-0">
                      <span className="line-clamp-2 break-words font-medium">
                        {task.match.source === 'title' ? (
                          <Highlight excerpt={task.match.excerpt} />
                        ) : (
                          task.title
                        )}
                      </span>
                      <span className="block break-words text-xs text-muted-foreground">
                        {task.projectName} · {task.listName} · {task.status.name}
                        {task.archived && ` · ${t('taskSearchArchived')}`}
                      </span>
                      <span className="mt-1 line-clamp-2 break-words text-xs/relaxed text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {t(sourceLabels[task.match.source])}
                        </span>
                        {task.match.source !== 'title' ? (
                          <>
                            {' '}
                            · <Highlight excerpt={task.match.excerpt} />
                          </>
                        ) : (
                          task.descriptionPreview && ` · ${task.descriptionPreview}`
                        )}
                      </span>
                    </span>
                    <ChevronRight aria-hidden className="mt-0.5 size-4 text-muted-foreground" />
                  </button>
                ))}
              </div>
              {!canSearch ? (
                <p className="px-2 pt-2 pb-5 text-muted-foreground">{t('taskSearchHelp')}</p>
              ) : !settled || search.isPending ? (
                <Loading />
              ) : search.isError && !search.data ? (
                <QueryError retry={search.refetch} />
              ) : !results.length ? (
                <p role="status" className="px-2 pt-2 pb-5 text-muted-foreground">
                  {t('taskSearchEmpty')}
                </p>
              ) : (
                search.hasNextPage && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={search.isFetching}
                    className="mt-2"
                    onClick={() => void search.fetchNextPage()}
                  >
                    {t(search.isFetchNextPageError ? 'm052' : 'taskSearchMore')}
                  </Button>
                )
              )}
            </div>
          </div>
          {selected && <SearchPreview key={selected.id} task={selected} />}
        </div>
        {selected && (
          <div className="hidden shrink-0 items-center gap-4 border-t px-4 py-2 text-xs text-muted-foreground sm:flex">
            <span className="flex items-center gap-1.5">
              <KbdGroup>
                <Kbd>
                  <ArrowUp />
                </Kbd>
                <Kbd>
                  <ArrowDown />
                </Kbd>
              </KbdGroup>
              {t('taskSearchNavigate')}
            </span>
            <span className="flex items-center gap-1.5">
              <Kbd>
                <CornerDownLeft />
              </Kbd>
              {t('taskSearchOpen')}
            </span>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
