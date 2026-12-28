import { TaskRowMenu } from './task-row-menu';
import { orderCompletedTasks } from './completed-order';
import { TaskSubtasks } from './task-subtasks';
import { toast } from 'sonner';
import { StatusChip } from './status-chip';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { CompactSelect } from '../shared/compact-select';
import { t } from '@/lib/i18n';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate, useParams, useRouter, useRouterState } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  Link as LinkIcon,
  Expand,
  PanelRight,
  FileText,
  ArrowLeft,
  ChevronUp,
  ChevronDown,
  X,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { api } from '@/lib/api';
import { keys } from '@/lib/query-client';
import type { CustomField, TaskChanges, TaskList, TaskDetail as Detail } from '@/lib/types';
import { formatDecimal } from '@/lib/format';
import { useLists, useProjects } from '../workspace/queries';
import { Loading, QueryError } from '../shared/feedback';
import { InlineEdit } from '../shared/inline-edit';
import { getDescriptionDraft } from '../lists/description-draft';
import { RichTextEditor } from './rich-text-editor';
import { readTaskQuery } from '@/lib/view-query';
import { useTaskActions, useTasks } from './queries';
import { AssigneeCombobox } from './assignee-combobox';
import { TagCombobox } from './tag-combobox';
import { DateCell } from './date-cell';
import { TaskCell } from './task-cell';
import { TaskTimeline } from './task-timeline';
import { timestamp } from './detail-cache';
import { TaskAttachments } from './task-attachments';

function TaskDescription({
  task,
  onSave,
}: {
  task: Detail;
  onSave: (description: string) => Promise<Detail>;
}) {
  const [draft] = useState(() => getDescriptionDraft(`task-${task.id}`, task.description));
  const snapshot = useSyncExternalStore(draft.subscribe, draft.getSnapshot);
  const uploading = useRef(false);
  const [isEditing, setEditing] = useState(() => snapshot.state !== 'saved');
  const saveHandler = useRef(onSave);
  useEffect(() => {
    saveHandler.current = onSave;
  }, [onSave]);
  useEffect(
    () => () => {
      void draft.flush((html) => saveHandler.current(html));
    },
    [draft]
  );
  return (
    <section aria-label={t('m292')} className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <FileText className="size-4" />
          {t('m292')}{' '}
        </h2>
        <span
          role="status"
          className={`text-[11px] ${snapshot.state === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}
        >
          {snapshot.state === 'saved'
            ? t('m293')
            : snapshot.state === 'error'
              ? t('m294')
              : snapshot.state === 'saving'
                ? t('m295')
                : t('m296')}
        </span>
      </div>
      {isEditing ? (
        <div
          data-description-editor
          onBlur={(event) => {
            if (uploading.current) return;
            if (
              event.currentTarget.contains(event.relatedTarget) ||
              (event.relatedTarget instanceof Element &&
                event.relatedTarget.closest('[data-slot="select-content"]'))
            )
              return;
            void draft
              .flush((html) => saveHandler.current(html))
              .then(() => {
                if (draft.getSnapshot().state !== 'error') setEditing(false);
              });
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || uploading.current) return;
            event.preventDefault();
            event.stopPropagation();
            void draft
              .flush((html) => saveHandler.current(html))
              .then(() => {
                if (draft.getSnapshot().state !== 'error') setEditing(false);
              });
          }}
        >
          <RichTextEditor
            taskId={task.id}
            onUploadingChange={(value) => {
              uploading.current = value;
            }}
            autoFocus
            value={snapshot.html}
            onChange={(html) => draft.update(html, (value) => saveHandler.current(value))}
            label={t('m297')}
          />
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          aria-label={t('m297')}
          className="min-h-20 cursor-text rounded px-3 py-3 text-sm hover:bg-accent/30 focus-visible:ring-1"
          onClick={(event) => {
            if (!(event.target instanceof Element && event.target.closest('a'))) setEditing(true);
          }}
          onKeyDown={(event) => {
            if (event.target instanceof Element && event.target.closest('a')) return;
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              setEditing(true);
            }
          }}
        >
          {snapshot.html.includes('<img ') || snapshot.html.replace(/<[^>]*>/g, '').trim() ? (
            <div className="rich-text" dangerouslySetInnerHTML={{ __html: task.description }} />
          ) : (
            <span className="text-muted-foreground">{t('addDescription')}</span>
          )}
        </div>
      )}
      {snapshot.state === 'error' && (
        <div className="flex items-center justify-between text-xs text-destructive">
          <span>{t('m298')}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void draft.flush((html) => saveHandler.current(html))}
          >
            {t('m299')}{' '}
          </Button>
        </div>
      )}
    </section>
  );
}
function FieldInput({
  task,
  field,
  onSave,
  disabled,
  list,
}: {
  list: TaskList;
  task: Detail;
  field: CustomField;
  onSave: (changes: TaskChanges) => Promise<unknown>;
  disabled: boolean;
}) {
  const value = task.values[field.id];
  if (field.type === 'formula')
    return (
      <span className="flex h-8 w-full items-center justify-end rounded border border-transparent px-1 py-1 text-right text-xs tabular-nums">
        {formatDecimal(typeof value === 'string' ? value : null, field)}
      </span>
    );
  if (field.type === 'checkbox')
    return (
      <Checkbox
        aria-label={field.name}
        checked={value === true}
        disabled={disabled}
        onCheckedChange={(checked) =>
          void onSave({ values: { [field.id]: checked === true } }).catch(() => {})
        }
      />
    );
  if (field.type === 'select')
    return (
      <CompactSelect
        className="compact-select w-full"
        aria-label={field.name}
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        onChange={(event) =>
          void onSave({ values: { [field.id]: event.target.value || null } }).catch(() => {})
        }
      >
        <option value="">{t('m291')}</option>
        {field.config.options?.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </CompactSelect>
    );
  if (field.type === 'date')
    return (
      <DateCell
        value={typeof value === 'string' ? value : null}
        label={field.name}
        disabled={disabled}
        onSave={(value) => onSave({ values: { [field.id]: value } })}
      />
    );
  if (field.type === 'text')
    return (
      <InlineEdit
        value={typeof value === 'string' ? value : ''}
        label={field.name}
        className="w-full text-xs"
        disabled={disabled}
        validate={() => undefined}
        onSave={(value) => onSave({ values: { [field.id]: value || null } })}
      />
    );
  return (
    <TaskCell
      task={task}
      column={{
        id: field.id,
        builtin: null,
        fieldId: field.id,
        isVisible: true,
        position: '',
        width: null,
        aggregation: 'none',
      }}
      list={list}
      fields={[field]}
      tags={[]}
      disabled={disabled}
      onSave={onSave}
    />
  );
}
function TaskWorkspace({
  task,
  isFullPage,
  returnToSearch,
}: {
  task: Detail;
  isFullPage: boolean;
  returnToSearch?: () => void;
}) {
  const lists = useLists(task.projectId);
  const currentList = lists.data?.find((list) => list.id === task.listId);
  const fallbackList = useQuery({
    queryKey: ['list-detail', task.listId],
    queryFn: ({ signal }) => api.list(task.listId, signal),
    enabled: lists.isSuccess && !currentList,
  });
  const list = {
    data: currentList ?? fallbackList.data,
    isError: lists.isError || fallbackList.isError,
    refetch: () => (lists.isError ? lists.refetch() : fallbackList.refetch()),
  };
  const projects = useProjects();
  const fields = useQuery({
    queryKey: keys.fields(task.projectId),
    queryFn: ({ signal }) => api.fields(task.projectId, signal),
  });
  const tags = useQuery({
    queryKey: keys.tags(task.projectId),
    queryFn: ({ signal }) => api.tags(task.projectId, signal),
  });
  const change = useTaskActions(task.listId);
  const location = useRouterState({ select: (state) => state.location });
  const views = 'views' in location.search ? location.search.views : undefined;
  const taskQuery =
    views?.[task.listId] ??
    readTaskQuery({
      ...list.data?.viewConfig.filters,
      sort: list.data?.viewConfig.sort,
      groupByStatus: list.data?.viewConfig.groupByStatus,
    }) ??
    {};
  const neighbors = useTasks(task.listId, taskQuery);
  const neighborTasks = orderCompletedTasks(
    neighbors.data?.tasks ?? [],
    list.data?.statuses ?? [],
    taskQuery
  );
  const ordered =
    taskQuery.groupByStatus === false
      ? neighborTasks
      : (list.data?.statuses.flatMap((status) =>
          neighborTasks.filter(
            (item) =>
              (neighborTasks.find((parent) => parent.id === item.parentId)?.statusId ??
                item.statusId) === status.id
          )
        ) ?? []);
  const currentIndex = ordered.findIndex((item) => item.id === task.id);
  const navigate = useNavigate();
  const openFullTask = (taskId: string) =>
    navigate({
      to: '/tasks/$taskId',
      params: { taskId },
      replace: !!returnToSearch,
      state: { taskSearchOrigin: returnToSearch ? location.state.taskSearchOrigin : undefined },
    });
  const [showEmptyFields, setShowEmptyFields] = useState(false);
  const emptyFields =
    fields.data?.filter((field) => task.values[field.id] == null || task.values[field.id] === '') ??
    [];
  const [duplicateError, setDuplicateError] = useState('');
  const save = (changes: TaskChanges) =>
    change.mutateAsync({ type: 'update', id: task.id, changes });
  const flush = async () => {
    const draft = getDescriptionDraft(`task-${task.id}`, task.description);
    await draft.flush((description) => save({ description }));
    if (draft.getSnapshot().state === 'error') throw new Error(t('m300'));
  };
  return (
    <div
      className={`task-workspace mx-auto flex w-full min-h-0 flex-col ${isFullPage ? 'h-[calc(100dvh-110px)] max-w-[1440px]' : 'h-full'}`}
    >
      <div className="z-10 flex shrink-0 items-center gap-1 border-b bg-background px-3 py-2 md:px-5">
        <div className="mr-2 flex shrink-0">
          {[
            {
              offset: -1,
              get label() {
                return t('m301');
              },
              Icon: ChevronUp,
            },
            {
              offset: 1,
              get label() {
                return t('m302');
              },
              Icon: ChevronDown,
            },
          ].map(({ offset, label, Icon }) => (
            <Button
              key={label}
              size="icon-sm"
              variant="ghost"
              aria-label={label}
              disabled={currentIndex < 0 || !ordered[currentIndex + offset] || change.isPending}
              onClick={() => {
                const next = ordered[currentIndex + offset];
                if (!next) return;
                void flush()
                  .then(() =>
                    isFullPage
                      ? openFullTask(next.code || next.id)
                      : navigate({
                          to: '.',
                          search: (previous) => ({ ...previous, task: next.code || next.id }),
                          resetScroll: false,
                        })
                  )
                  .catch(() => {});
              }}
            >
              <Icon />
            </Button>
          ))}
        </div>
        <nav
          aria-label={t('m303')}
          className="min-w-0 flex-1 truncate text-xs text-muted-foreground"
        >
          <Link to="/projects/$projectId" params={{ projectId: task.projectCode }}>
            {projects.data?.find((project) => project.id === task.projectId)?.name ?? t('m304')}
          </Link>
          <span className="px-2">{t('m305')}</span>
          <Link
            to="/projects/$projectId/lists/$listId"
            params={{ projectId: task.projectCode, listId: task.listId }}
          >
            {list.data?.name ?? t('m306')}
          </Link>
        </nav>
        <TaskRowMenu task={task} disabled={change.isPending} statuses={list.data?.statuses} />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('copyLink')}
              onClick={() => {
                void navigator.clipboard
                  .writeText(new URL(`/tasks/${task.code}`, window.location.origin).href)
                  .then(() => toast.success(t('linkCopied')))
                  .catch(() => toast.error(t('copyLinkFailed')));
              }}
            >
              <LinkIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('copyLink')}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-sm"
              aria-label={t('m308')}
              variant="ghost"
              disabled={change.isPending}
              onClick={() => {
                setDuplicateError('');
                void flush()
                  .then(() => change.mutateAsync({ type: 'duplicate', id: task.id }))
                  .then((copy) =>
                    isFullPage
                      ? openFullTask(copy.code)
                      : navigate({
                          to: '.',
                          search: (previous) => ({ ...previous, task: copy.code }),
                          resetScroll: false,
                        })
                  )
                  .catch((error: unknown) =>
                    setDuplicateError(error instanceof Error ? error.message : t('m307'))
                  );
              }}
            >
              <Copy />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('m308')}</TooltipContent>
        </Tooltip>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={isFullPage ? t('m309') : t('m310')}
          onClick={() => {
            void (isFullPage
              ? navigate({
                  to: '/projects/$projectId/lists/$listId',
                  params: { projectId: task.projectCode, listId: task.listId },
                  search: (previous) => ({ ...previous, task: task.code }),
                })
              : navigate({ to: '/tasks/$taskId', params: { taskId: task.code } }));
          }}
        >
          {isFullPage ? <PanelRight /> : <Expand />}
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('m027')}
          title={t(returnToSearch ? 'taskSearchBack' : 'm311')}
          onClick={() => {
            if (returnToSearch) {
              returnToSearch();
              return;
            }
            void (isFullPage
              ? navigate({
                  to: '/projects/$projectId/lists/$listId',
                  params: { projectId: task.projectCode, listId: task.listId },
                })
              : navigate({
                  to: '.',
                  search: (previous) => ({ ...previous, task: undefined }),
                  resetScroll: false,
                }));
          }}
        >
          <X />
        </Button>
      </div>
      <div className="task-workspace-panels grid min-h-0 flex-1 md:grid-cols-[minmax(0,1fr)_minmax(340px,36%)]">
        <div className="task-workspace-main min-w-0 space-y-7 overflow-y-auto px-5 py-6 md:px-9">
          <div>
            <p className="mb-2 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              {task.code}
            </p>
            <h1>
              <InlineEdit
                key={task.id}
                value={task.title}
                label={t('m313')}
                maxLength={500}
                multiline
                className="w-full text-2xl font-semibold tracking-tight"
                disabled={change.isPending}
                onSave={(title) => save({ title })}
              />
            </h1>
            {change.isPending && (
              <span role="status" className="text-xs text-muted-foreground">
                {t('m050')}{' '}
              </span>
            )}
            {duplicateError && (
              <p role="alert" className="text-xs text-destructive">
                {duplicateError}
              </p>
            )}
          </div>
          <div className="grid gap-x-7 gap-y-3 text-xs lg:grid-cols-2">
            <div className="grid grid-cols-[80px_minmax(0,1fr)] items-center gap-3">
              <span className="text-muted-foreground">{t('m015')}</span>
              {list.data ? (
                <StatusChip
                  task={task}
                  list={list.data}
                  disabled={change.isPending}
                  onSave={save}
                />
              ) : list.isError ? (
                <QueryError retry={list.refetch} />
              ) : (
                <span>{t('m171')}</span>
              )}
            </div>
            <div className="grid grid-cols-[80px_minmax(0,1fr)] items-center gap-3">
              <span className="text-muted-foreground">{t('m105')}</span>
              <AssigneeCombobox
                showNames
                task={task}
                projectId={task.projectId}
                disabled={change.isPending}
                onSave={save}
              />
            </div>
            <div className="grid grid-cols-[80px_minmax(0,1fr)] items-center gap-3">
              <span className="text-muted-foreground">{t('m016')}</span>
              {tags.isError ? (
                <QueryError retry={tags.refetch} />
              ) : (
                <TagCombobox
                  task={task}
                  projectId={task.projectId}
                  tags={tags.data ?? []}
                  disabled={tags.isPending}
                />
              )}
            </div>
            <div className="grid grid-cols-[80px_minmax(0,1fr)] items-center gap-3">
              <span className="text-muted-foreground">{t('m314')}</span>
              <div className="flex min-w-0 items-center gap-1">
                <DateCell
                  value={task.startDate}
                  label={t('m315')}
                  disabled={change.isPending}
                  onSave={(startDate) => save({ startDate })}
                />
                <span className="text-muted-foreground">{t('m316')}</span>
                <DateCell
                  value={task.dueDate}
                  label={t('m317')}
                  disabled={change.isPending}
                  onSave={(dueDate) => save({ dueDate })}
                />
              </div>
            </div>
          </div>
          <TaskDescription
            key={task.id}
            task={task}
            onSave={(description) => save({ description })}
          />
          <section aria-label={t('m078')} className="space-y-3">
            <h2 className="text-sm font-semibold">{t('m078')}</h2>
            <div className="divide-y border-y">
              {list.data &&
                fields.data
                  ?.filter((field) => showEmptyFields || !emptyFields.includes(field))
                  .map((field) => (
                    <div
                      key={field.id}
                      className="grid min-h-10 grid-cols-[minmax(100px,1fr)_minmax(0,180px)] items-center gap-4 px-2 text-xs"
                    >
                      <span className="text-muted-foreground">{field.name}</span>
                      <FieldInput
                        list={list.data!}
                        task={task}
                        field={field}
                        onSave={save}
                        disabled={change.isPending}
                      />
                    </div>
                  ))}
              {fields.isError && <QueryError retry={fields.refetch} />}
            </div>
            {!!emptyFields.length && (
              <Button
                size="sm"
                variant="ghost"
                className="text-xs text-muted-foreground"
                onClick={() => setShowEmptyFields(!showEmptyFields)}
              >
                <ChevronDown className={`size-3 ${showEmptyFields ? 'rotate-180' : ''}`} />
                {t(
                  showEmptyFields
                    ? emptyFields.length === 1
                      ? 'hideEmptyField'
                      : 'hideEmptyFields'
                    : emptyFields.length === 1
                      ? 'showEmptyField'
                      : 'showEmptyFields',
                  {
                    count: emptyFields.length,
                  }
                )}
              </Button>
            )}
            {!fields.isPending && !fields.data?.length && (
              <p className="text-xs text-muted-foreground">{t('m318')}</p>
            )}
          </section>
          {list.data && <TaskSubtasks task={task} list={list.data} isFullPage={isFullPage} />}
          <TaskAttachments key={`attachments-${task.id}`} task={task} />
          <p className="border-t pt-3 text-[10px] text-muted-foreground">
            {t('m319')} {task.createdBy} {t('m075')} {timestamp(task.createdAt)}
          </p>
        </div>
        <aside className="min-h-0 min-w-0 border-t bg-muted/10 md:border-t-0 md:border-l">
          <TaskTimeline key={`timeline-${task.id}`} task={task} />
        </aside>
      </div>
    </div>
  );
}
function TaskContent({
  taskId,
  isFullPage,
  returnToSearch,
}: {
  taskId: string;
  isFullPage: boolean;
  returnToSearch?: () => void;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const searchOrigin = useRouterState({ select: (state) => state.location.state.taskSearchOrigin });
  const isCode = /^[a-z][a-z0-9]{0,5}-[0-9]+$/i.test(taskId);
  const reference = useQuery({
    queryKey: ['task-reference', taskId],
    queryFn: async ({ signal }) => {
      const detail = await api.task(taskId, signal);
      client.setQueryData<Detail | undefined>(keys.task(detail.id), (previous) =>
        previous?.code === detail.code ? undefined : detail
      );
      return detail.id;
    },
    enabled: isCode,
  });
  const id = isCode ? reference.data : taskId;
  const task = useQuery({
    queryKey: keys.task(id ?? ''),
    queryFn: ({ signal }) => api.task(id!, signal),
    enabled: !!id,
  });
  const currentCode = task.data?.code;
  const redirectCode = isFullPage && isCode && currentCode !== taskId ? currentCode : undefined;
  useEffect(() => {
    if (redirectCode)
      void navigate({
        to: '/tasks/$taskId',
        params: { taskId: redirectCode },
        replace: true,
        state: { taskSearchOrigin: searchOrigin },
      });
  }, [navigate, redirectCode, searchOrigin]);
  if (isCode && reference.isError) return <QueryError retry={reference.refetch} />;
  if (redirectCode || task.isPending) return <Loading />;
  if (task.isError) return <QueryError retry={task.refetch} />;
  return (
    <TaskWorkspace
      key={task.data.id}
      task={task.data}
      isFullPage={isFullPage}
      returnToSearch={returnToSearch}
    />
  );
}
export function TaskDrawer() {
  const location = useRouterState({ select: (state) => state.location });
  const navigate = useNavigate();
  const taskId =
    'task' in location.search && typeof location.search.task === 'string'
      ? location.search.task
      : undefined;
  if (!taskId) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open)
          void navigate({
            to: '.',
            search: (previous) => ({ ...previous, task: undefined }),
            resetScroll: false,
          });
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="task-modal block h-[90dvh] w-[calc(100vw-64px)] max-w-[1320px] overflow-hidden bg-background p-0 sm:max-w-[1320px]"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest(
              '[data-inline-edit], [data-link-form], [data-description-editor], .comment-composer'
            )
          )
            event.preventDefault();
        }}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{t('m320')}</DialogTitle>
          <DialogDescription>{t('m321')} </DialogDescription>
        </DialogHeader>
        <TaskContent key={taskId} taskId={taskId} isFullPage={false} />
      </DialogContent>
    </Dialog>
  );
}
export function TaskPage() {
  const { taskId } = useParams({ from: '/tasks/$taskId' });
  const router = useRouter();
  const searchOrigin = useRouterState({ select: (state) => state.location.state.taskSearchOrigin });
  const returnToSearch =
    searchOrigin && router.history.canGoBack() ? () => router.history.back() : undefined;
  return (
    <main className="py-2">
      <div className="mx-auto max-w-[1440px] px-6 pb-2">
        {returnToSearch ? (
          <Button variant="ghost" size="sm" onClick={returnToSearch}>
            <ArrowLeft />
            {t('taskSearchBack')}
          </Button>
        ) : (
          <Button asChild variant="ghost" size="sm">
            <Link to="/">
              <ArrowLeft />
              {t('m322')}{' '}
            </Link>
          </Button>
        )}
      </div>
      <TaskContent key={taskId} taskId={taskId} isFullPage returnToSearch={returnToSearch} />
    </main>
  );
}
