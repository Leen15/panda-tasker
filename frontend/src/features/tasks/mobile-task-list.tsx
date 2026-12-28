import { TaskIndicators } from './task-indicators';
import { useSubtaskContext } from './use-subtask-tree';
import {
  ExpandSubtasks,
  ParentBreadcrumb,
  SubtaskCount,
  SubtaskInlineAdd,
  SubtaskToggle,
} from './subtask-tree';
import { Fragment, useState, type ReactNode } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { useNavigate } from '@tanstack/react-router';
import { ChevronDown, ListChecks, CalendarDays, GripVertical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { CompactAddTask } from './compact-add-task';
import { StatusChip } from './status-chip';
import { TaskStatusToggle } from './task-status-toggle';

import {
  BUILTIN_LABELS,
  colorValue,
  formatCount,
  formatTaskCount,
  formatDate,
  formatDecimal,
} from '@/lib/format';
import { t } from '@/lib/i18n';
import type {
  AggregateValues,
  CustomField,
  Tag,
  TaskList,
  TaskQuery,
  TaskQueryResult,
  Task,
} from '@/lib/types';
import { useSelection } from './task-selection';
import { useTaskActions } from './queries';
import { AssigneeCombobox } from './assignee-combobox';
import { TagCombobox } from './tag-combobox';
import { TaskRowMenu } from './task-row-menu';
import { isOrderedByCompletion } from './completed-order';
import { useListChange } from '../workspace/queries';

function MobileTotals({
  values,
  list,
  fields,
  label,
  compact = false,
}: {
  values: AggregateValues;
  list: TaskList;
  fields: CustomField[];
  label: string;
  compact?: boolean;
}) {
  if (compact) {
    const totals = list.columns
      .filter((column) => column.isVisible && column.aggregation !== 'none')
      .map((column) =>
        formatDecimal(
          values[column.id],
          column.aggregation === 'count'
            ? undefined
            : fields.find((field) => field.id === column.fieldId)
        )
      );
    if (!totals.length) return null;
    return (
      <Popover>
        <PopoverTrigger asChild>
          <button
            aria-label={label}
            className="ml-auto min-w-0 truncate rounded px-1 py-2 text-[10px] text-muted-foreground hover:bg-accent"
          >
            Σ {totals.join(' · ')}
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
          <MobileTotals values={values} list={list} fields={fields} label={label} />
        </PopoverContent>
      </Popover>
    );
  }
  return (
    <div
      aria-label={label}
      className="flex flex-wrap gap-x-4 gap-y-1 border-t px-3 py-3 text-xs text-muted-foreground"
    >
      {!compact && (
        <span className="font-medium">
          {t('m186')} {label}
        </span>
      )}
      {list.columns
        .filter((column) => column.isVisible && column.aggregation !== 'none')
        .map((column) => {
          const field = fields.find((field) => field.id === column.fieldId);
          return (
            <span key={column.id} className="shrink-0 tabular-nums">
              {field?.name ?? (column.builtin ? BUILTIN_LABELS[column.builtin] : '')}:{' '}
              {formatDecimal(values[column.id], column.aggregation === 'count' ? undefined : field)}
            </span>
          );
        })}
    </div>
  );
}
function fieldSummary(task: Task, field: CustomField) {
  const value = task.values[field.id];
  if (value == null || value === '') return null;
  if (['number', 'currency', 'formula'].includes(field.type))
    return formatDecimal(typeof value === 'string' ? value : null, field);
  if (field.type === 'date') return formatDate(String(value));
  if (field.type === 'checkbox') return value ? t('m098') : t('m099');
  if (field.type === 'select')
    return field.config.options?.find((option) => option.id === value)?.name ?? null;
  return String(value);
}
function MobileStatusHeader({ id, children }: { id: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `group:${id}` });
  return (
    <div
      ref={setNodeRef}
      className={`sticky top-0 z-10 flex h-10 min-w-0 items-center gap-2 border-y px-1 ${isOver ? 'bg-accent' : 'bg-background'}`}
    >
      {children}
    </div>
  );
}

function MobileSortableList({ tasks, children }: { tasks: Task[]; children: ReactNode }) {
  return (
    <SortableContext items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
      <ul className="divide-y">{children}</ul>
    </SortableContext>
  );
}

function MobileTaskRow({
  task,
  list,
  isSelecting,
  disabled,
  dragDisabled,
  onOpen,
  children,
}: {
  task: Task;
  list: TaskList;
  isSelecting: boolean;
  disabled: boolean;
  dragDisabled: boolean;
  onOpen: () => void;
  children: (dragHandle: ReactNode) => ReactNode;
}) {
  const tree = useSubtaskContext();
  const selection = useSelection();
  const nested = tree?.isNested(task) ?? false;
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id, disabled: dragDisabled });
  return (
    <li
      ref={setNodeRef}
      data-task-id={task.id}
      data-parent-id={nested ? task.parentId : undefined}
      style={{
        paddingLeft: nested ? 32 : 0,
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      onClick={(event) => {
        if (
          !(event.target instanceof Element) ||
          !event.currentTarget.contains(event.target) ||
          event.target.closest('button, input, [role="checkbox"], [role="menuitem"]')
        )
          return;
        onOpen();
      }}
      className={`group/row relative flex min-w-0 gap-1 py-2 ${isDragging ? 'bg-accent opacity-70' : selection.selected[task.id] ? 'bg-accent/40' : ''}`}
    >
      {isSelecting && (
        <div className="flex h-11 shrink-0 items-center">
          <Checkbox
            aria-label={t('m197', { v0: task.title })}
            checked={!!selection.selected[task.id]}
            disabled={disabled}
            onCheckedChange={(checked) => selection.toggle([task], checked === true)}
          />
        </div>
      )}
      <div className={isSelecting ? 'w-5 shrink-0' : 'absolute top-2 -left-3 z-10 w-5'}>
        <SubtaskToggle task={task} />
      </div>
      <TaskStatusToggle task={task} list={list} disabled={disabled} />
      {children(
        <button
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          type="button"
          disabled={dragDisabled}
          aria-label={t('m325', { v0: task.title })}
          className="absolute top-0 right-full mr-1 flex h-9 w-11 min-h-9! touch-none items-start justify-center rounded text-muted-foreground active:bg-accent disabled:touch-auto disabled:opacity-40"
        >
          <GripVertical className="mt-1.5 size-4" />
        </button>
      )}
    </li>
  );
}

export function MobileTaskList({
  list,
  result,
  fields,
  tags,
  isSorted,
  query,
  isGrouped,
  canDrag,
  isDragSaving,
}: {
  list: TaskList;
  result: TaskQueryResult;
  fields: CustomField[];
  tags: Tag[];
  isSorted: boolean;
  query: TaskQuery;
  isGrouped: boolean;
  canDrag: (task: Task) => boolean;
  isDragSaving: boolean;
}) {
  const navigate = useNavigate();
  const tree = useSubtaskContext();
  const visibleTasks = tree?.rows ?? result.tasks;
  const selection = useSelection();
  const [isSelecting, setSelecting] = useState(false);
  const changeView = useListChange(list.projectId);
  const collapsed = list.viewConfig.collapsedStatusIds ?? [];
  const actions = useTaskActions(list.id);
  const disabled = actions.isPending || selection.isPending;
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const groups = isGrouped
    ? list.statuses.map((status) => ({
        status,
        tasks: visibleTasks.filter((task) => (tree?.groupId(task) ?? task.statusId) === status.id),
      }))
    : [{ status: null, tasks: visibleTasks }];
  return (
    <div data-testid="mobile-task-list" className="min-w-0 pb-6">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span>{formatTaskCount(result.total)}</span>
        <ExpandSubtasks />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={isSelecting ? t('m192') : t('m193')}
          onClick={() => {
            setSelecting(!isSelecting);
            if (isSelecting) selection.toggle(result.tasks, false);
          }}
        >
          <ListChecks />
        </Button>
      </div>
      {groups.map(({ status, tasks }) => {
        const aggregate = status ? result.aggregates.byStatus[status.id] : undefined;
        const isCollapsed = !!status && collapsed.includes(status.id);
        const createStatus = status ?? list.statuses[0];
        return (
          <section
            key={status?.id ?? 'flat'}
            aria-label={status ? t('m195', { v0: status.name }) : t('groupNone')}
            className="min-w-0 border-b"
          >
            {status && (
              <MobileStatusHeader id={status.id}>
                {isSelecting && (
                  <Checkbox
                    aria-label={t('m196', { v0: status.name })}
                    checked={!!tasks.length && tasks.every((task) => !!selection.selected[task.id])}
                    onCheckedChange={(checked) => selection.toggle(tasks, checked === true)}
                  />
                )}
                <button
                  className="flex h-10 min-w-0 shrink-0 items-center gap-2 text-xs font-medium"
                  aria-label={t('m195', { v0: status.name })}
                  aria-expanded={!isCollapsed}
                  disabled={changeView.isPending}
                  onClick={() =>
                    changeView.mutate({
                      id: list.id,
                      viewConfig: {
                        ...list.viewConfig,
                        collapsedStatusIds: isCollapsed
                          ? collapsed.filter((id) => id !== status.id)
                          : [...collapsed, status.id],
                      },
                    })
                  }
                >
                  <ChevronDown className={`size-3 ${isCollapsed ? '-rotate-90' : ''}`} />
                  <span
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ background: colorValue(status.color) }}
                  />
                  <span className="max-w-28 truncate">{status.name}</span>
                  <span className="text-muted-foreground">
                    {formatCount(aggregate?.count ?? 0)}
                  </span>
                </button>
                <MobileTotals
                  compact
                  values={aggregate?.values ?? {}}
                  list={list}
                  fields={fields}
                  label={t('m201', { v0: status.name })}
                />
              </MobileStatusHeader>
            )}
            {!isCollapsed && (
              <>
                <MobileSortableList tasks={tasks}>
                  {tasks.map((task) => {
                    const currentStatus = list.statuses.find(
                      (candidate) => candidate.id === task.statusId
                    )!;
                    const summary = list.columns
                      .filter((column) => column.isVisible && column.fieldId)
                      .flatMap((column) => {
                        const field = fields.find(
                          (field) => field.id === column.fieldId && !field.archivedAt
                        );
                        const value = field ? fieldSummary(task, field) : null;
                        return field && value ? [{ field, value }] : [];
                      })
                      .slice(0, 2);
                    return (
                      <Fragment key={task.id}>
                        <MobileTaskRow
                          task={task}
                          list={list}
                          isSelecting={isSelecting}
                          disabled={disabled}
                          dragDisabled={isSorted || disabled || isDragSaving || !canDrag(task)}
                          onOpen={() =>
                            void navigate({
                              to: '/tasks/$taskId',
                              params: { taskId: task.code || task.id },
                            })
                          }
                        >
                          {(dragHandle) => (
                            <>
                              <div className="min-w-0 flex-1">
                                <ParentBreadcrumb task={task} />
                                <div className="flex min-w-0 items-start gap-1">
                                  <button
                                    className="min-w-0 py-1 text-left text-[13px] font-medium"
                                    onClick={() =>
                                      void navigate({
                                        to: '/tasks/$taskId',
                                        params: { taskId: task.code || task.id },
                                      })
                                    }
                                  >
                                    <span className="line-clamp-2 break-words">{task.title}</span>
                                  </button>
                                  <TaskIndicators task={task} />
                                  <SubtaskCount task={task} />
                                  <TagCombobox
                                    compact
                                    task={task}
                                    projectId={list.projectId}
                                    tags={tags}
                                    disabled={disabled}
                                  />
                                </div>
                                <div className="relative">
                                  {dragHandle}
                                  <div className="flex h-7 min-w-0 items-center gap-2 overflow-hidden text-[10px] text-muted-foreground">
                                    <StatusChip
                                      task={task}
                                      list={list}
                                      disabled={disabled}
                                      onSave={(changes) =>
                                        actions.mutateAsync({
                                          type: 'update',
                                          id: task.id,
                                          changes,
                                        })
                                      }
                                    />
                                    <AssigneeCombobox
                                      compact
                                      task={task}
                                      projectId={list.projectId}
                                      disabled={disabled}
                                      onSave={(changes) =>
                                        actions.mutateAsync({
                                          type: 'update',
                                          id: task.id,
                                          changes,
                                        })
                                      }
                                    />
                                    {task.dueDate && (
                                      <span
                                        aria-label={t('m200', { v0: task.title })}
                                        className={`flex shrink-0 items-center gap-1 ${currentStatus.category !== 'completed' && task.dueDate < todayKey ? 'text-destructive' : task.dueDate === todayKey ? 'text-amber-500' : ''}`}
                                      >
                                        <CalendarDays className="size-3" />
                                        {formatDate(task.dueDate)}
                                      </span>
                                    )}
                                    {summary.map(({ field, value }) => (
                                      <span
                                        key={field.id}
                                        title={`${field.name}: ${value}`}
                                        className="min-w-0 truncate tabular-nums"
                                        data-testid="mobile-field-summary"
                                      >
                                        {value}
                                      </span>
                                    ))}
                                    {task.code && (
                                      <span className="shrink-0 font-mono">{task.code}</span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <TaskRowMenu
                                statuses={list.statuses}
                                task={task}
                                disabled={disabled}
                                reorderTasks={
                                  isSorted ||
                                  (!task.parentId && isOrderedByCompletion(query, currentStatus))
                                    ? undefined
                                    : tasks.filter(
                                        (candidate) => candidate.parentId === task.parentId
                                      )
                                }
                              />
                            </>
                          )}
                        </MobileTaskRow>
                        {tree?.adding === task.id && (
                          <li>
                            <SubtaskInlineAdd parent={task} />
                          </li>
                        )}
                      </Fragment>
                    );
                  })}
                </MobileSortableList>
                {createStatus && (
                  <CompactAddTask
                    disabled={disabled}
                    create={(title) =>
                      actions.mutateAsync({
                        type: 'create',
                        title,
                        statusId: createStatus.id,
                        temporaryId: crypto.randomUUID(),
                      })
                    }
                    name={createStatus.name}
                  />
                )}
              </>
            )}
          </section>
        );
      })}
      <MobileTotals
        values={result.aggregates.total}
        list={list}
        fields={fields}
        label={t('m202')}
      />
    </div>
  );
}
