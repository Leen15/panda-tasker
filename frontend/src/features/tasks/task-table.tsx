import { SubtaskTreeContext, useSubtaskContext, useSubtaskTree } from './use-subtask-tree';
import { ExpandSubtasks, SubtaskInlineAdd, SubtaskToggle } from './subtask-tree';
import { formatCount, formatTaskCount } from '@/lib/format';
import { dragAccessibility } from '@/lib/drag-accessibility';
import { t } from '@/lib/i18n';
import { useIsMobile } from '@/hooks/use-mobile';
import { isOrderedByCompletion, orderCompletedTasks } from './completed-order';
import { MobileTaskList } from './mobile-task-list';
import { Checkbox } from '@/components/ui/checkbox';
import { useSelection } from './task-selection';
import {
  Fragment,
  memo,
  useCallback,
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type CollisionDetection,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  FlexRender,
  columnResizingFeature,
  columnSizingFeature,
  createColumnHelper,
  tableFeatures,
  useTable,
  type Cell,
  type CellContext,
  type ColumnSizingState,
  type columnResizingState,
  type Row,
} from '@tanstack/react-table';
import { ChevronDown, GripVertical } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { CompactAddTask } from './compact-add-task';
import { BUILTIN_LABELS, colorValue, formatDecimal } from '@/lib/format';
import type {
  AggregateValues,
  CustomField,
  ListColumn,
  Status,
  Tag,
  Task,
  TaskChanges,
  TaskList,
  TaskQuery,
} from '@/lib/types';
import { useListChange } from '../workspace/queries';
import { Loading, QueryError } from '../shared/feedback';
import { TaskCell } from './task-cell';
import { useTaskActions, useTasks } from './queries';

function columnLabel(column: ListColumn, fields: CustomField[]) {
  return column.builtin
    ? BUILTIN_LABELS[column.builtin]
    : (fields.find((field) => field.id === column.fieldId)?.name ?? t('m327'));
}
function defaultWidth(column: ListColumn, fields: CustomField[]) {
  const field = fields.find((field) => field.id === column.fieldId);
  const base =
    column.builtin === 'title'
      ? 280
      : field?.type === 'checkbox'
        ? 64
        : column.builtin === 'status'
          ? 96
          : field?.type === 'number'
            ? 80
            : field?.type === 'text'
              ? 120
              : 104;
  // Leave room for cell padding, sorting and the resize target, including wide glyphs.
  const label = columnLabel(column, fields);
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (context) context.font = '500 11px Inter Variable, sans-serif';
  return Math.min(
    1200,
    Math.max(base, Math.ceil(context?.measureText(label).width ?? label.length * 8) + 36)
  );
}
const clampWidth = (width: number) => Math.min(1200, Math.max(40, Math.round(width)));

const FEATURES = tableFeatures({ columnSizingFeature, columnResizingFeature });
const HELPER = createColumnHelper<typeof FEATURES, Task>();
const EMPTY_FIELDS: CustomField[] = [];
const EMPTY_TAGS: Tag[] = [];
const EMPTY_TASKS: Task[] = [];
const TASK_COLLISIONS: CollisionDetection = (args) => {
  if (!args.pointerCoordinates) return closestCenter(args);
  const pointerCollisions = pointerWithin(args);
  if (pointerCollisions.length) return pointerCollisions;
  // Sortable rows move out of the pointer's way. In the resulting gap, prefer a
  // row over a group header; headers are targets only when explicitly hovered.
  return closestCenter({
    ...args,
    droppableContainers: args.droppableContainers.filter(
      (container) => !String(container.id).startsWith('group:')
    ),
  });
};
type CellEnvironment = {
  list: TaskList;
  fields: CustomField[];
  tags: Tag[];
  disabled: boolean;
  update: (id: string, changes: TaskChanges) => Promise<unknown>;
};
const CellEnvironmentContext = createContext<CellEnvironment | null>(null);
const TaskCellRenderer = memo(function TaskCellRenderer({
  row,
  column,
}: CellContext<typeof FEATURES, Task, unknown>) {
  const environment = useContext(CellEnvironmentContext);
  const tree = useSubtaskContext();
  const update = environment?.update;
  const onSave = useCallback(
    (changes: TaskChanges) => update?.(row.id, changes) ?? Promise.resolve(),
    [update, row.id]
  );
  if (!environment) return null;
  const config = environment.list.columns.find((c) => c.id === column.id);
  if (!config) return null;
  return (
    <TaskCell
      task={row.original}
      column={config}
      list={environment.list}
      fields={environment.fields}
      tags={environment.tags}
      disabled={environment.disabled}
      isNested={tree?.isNested(row.original) ?? false}
      onSave={onSave}
    />
  );
});

function SortableTaskRow({
  row,
  disabled,
  isSelected,
  select,
  titleColumnId,
}: {
  isSelected: boolean;
  select: (isRange: boolean) => void;
  row: Row<typeof FEATURES, Task>;
  titleColumnId?: string;
  disabled: boolean;
}) {
  const selection = useSelection();
  const tree = useSubtaskContext();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: row.id,
    disabled,
  });
  return (
    <>
      <tr
        ref={setNodeRef}
        data-task-id={row.id}
        data-parent-id={tree?.isNested(row.original) ? row.original.parentId : undefined}
        aria-selected={isSelected}
        className={`task-row group/row border-b hover:bg-muted/40 ${isDragging ? 'relative z-10 bg-accent opacity-70' : isSelected ? 'bg-accent/50' : ''}`}
        style={{ transform: CSS.Transform.toString(transform), transition }}
      >
        <td className="p-0" data-testid="task-gutter">
          <div className="flex w-[60px] items-center">
            <button
              ref={setActivatorNodeRef}
              {...attributes}
              {...listeners}
              disabled={disabled}
              aria-label={t('m325', { v0: row.original.title })}
              className="gutter-control text-muted-foreground flex h-8 w-5 shrink-0 touch-none items-center justify-center rounded hover:bg-accent"
            >
              <GripVertical className="size-3.5" />
            </button>
            <div className="gutter-control flex w-5 shrink-0 items-center justify-center">
              <Checkbox
                className="after:-inset-x-0.5"
                aria-label={t('m197', { v0: row.original.title })}
                checked={isSelected}
                onClick={(event) => select(event.shiftKey)}
                disabled={selection.isPending}
              />
            </div>
            <div className="w-5 shrink-0">
              <SubtaskToggle task={row.original} />
            </div>
          </div>
        </td>
        <TaskRowCells cells={row.getAllCells()} titleColumnId={titleColumnId} />
      </tr>
      {tree?.adding === row.id && (
        <tr>
          <td colSpan={row.getAllCells().length + 1}>
            <SubtaskInlineAdd parent={row.original} />
          </td>
        </tr>
      )}
    </>
  );
}
// dnd-kit updates sortable rows on pointer/focus changes; keep their cell trees intact.
const TaskRowCells = memo(function TaskRowCells({
  cells,
  titleColumnId,
}: {
  cells: Cell<typeof FEATURES, Task, unknown>[];
  titleColumnId?: string;
}) {
  return cells.map((cell) => (
    <td
      key={cell.id}
      className={`h-10 overflow-hidden border-r border-border/40 last:border-r-0 ${cell.column.id === titleColumnId ? 'pr-2' : 'px-2'}`}
    >
      <FlexRender cell={cell} />
    </td>
  ));
});

function GroupBody({
  status,
  header,
  children,
}: {
  status: Status;
  header: ReactNode;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `group:${status.id}` });
  return (
    <tbody data-status-id={status.id} className={isOver ? 'bg-accent/40' : ''}>
      <tr ref={setNodeRef} className="border-y bg-muted/25">
        {header}
      </tr>
      {children}
    </tbody>
  );
}
function TotalsRow({
  columns,
  fields,
  values,
  label,
  overall = false,
}: {
  columns: ListColumn[];
  fields: CustomField[];
  values: AggregateValues;
  label: string;
  overall?: boolean;
}) {
  return (
    <tr
      data-testid={overall ? 'list-totals' : 'group-totals'}
      className={`${overall ? 'bg-muted/60 font-medium' : 'bg-muted/20'} border-b text-[11px] text-muted-foreground`}
    >
      <td aria-label={label} className="px-1 py-2 text-center">
        {t('m186')}{' '}
      </td>
      {columns.map((column, index) => {
        const field = fields.find((f) => f.id === column.fieldId);
        const isNumeric = field && ['number', 'currency', 'formula'].includes(field.type);
        return (
          <td
            key={column.id}
            className="h-8 px-3 text-right tabular-nums"
            data-aggregate-column={column.id}
          >
            {(isNumeric && column.aggregation !== 'none') || column.aggregation === 'count' ? (
              <span title={`${column.aggregation} · ${field?.name ?? column.builtin}`}>
                {formatDecimal(
                  values[column.id],
                  column.aggregation === 'count' ? undefined : field
                )}
              </span>
            ) : index === 0 ? (
              <span className="block text-left">{label}</span>
            ) : null}
          </td>
        );
      })}
    </tr>
  );
}
function AddTaskRow({
  status,
  colSpan,
  disabled,
  create,
}: {
  status: Status;
  colSpan: number;
  disabled: boolean;
  create: (title: string) => Promise<unknown>;
}) {
  return (
    <tr>
      <td aria-hidden="true" className="p-0" />
      <td colSpan={colSpan - 1} className="h-8 px-3">
        <CompactAddTask name={status.name} disabled={disabled} create={create} />
      </td>
    </tr>
  );
}

export function TaskTable({
  list,
  query,
  setQuery,
  fields = EMPTY_FIELDS,
  tags = EMPTY_TAGS,
  hasMetadataError,
  retryMetadata,
  onResize,
}: {
  list: TaskList;
  query: TaskQuery;
  setQuery: (query: TaskQuery) => void;
  fields?: CustomField[];
  tags?: Tag[];
  hasMetadataError: boolean;
  retryMetadata: () => void;
  onResize: (id: string, width: number) => void;
}) {
  const isMobile = useIsMobile();
  const result = useTasks(list.id, query);
  const selection = useSelection();
  const [dragCount, setDragCount] = useState(0);
  const selectionAnchor = useRef<string | null>(null);
  const actions = useTaskActions(list.id);
  const { mutateAsync: changeTask, isPending: isTaskSaving } = actions;
  const viewChange = useListChange(list.projectId);
  const loadedTasks = result.data?.tasks ?? EMPTY_TASKS;
  const tasks = useMemo(
    () => orderCompletedTasks(loadedTasks, list.statuses, query),
    [loadedTasks, list.statuses, query]
  );
  const tree = useSubtaskTree(list.id, tasks);
  const { reconcile, isPending: isBulkSaving } = selection;
  useEffect(() => () => reconcile(list.id, []), [list.id, reconcile]);
  useEffect(() => {
    // Reconcile only confirmed query results, preserving selection during optimistic rollback.
    if (result.isSuccess && !result.isFetching && !isTaskSaving && !isBulkSaving)
      reconcile(list.id, tasks);
  }, [list.id, tasks, result.isSuccess, result.isFetching, isTaskSaving, isBulkSaving, reconcile]);
  const isViewSaving = viewChange.isPending;

  const visibleColumns = useMemo(
    () =>
      list.columns.filter(
        (c) =>
          c.builtin !== 'tags' &&
          c.isVisible &&
          (c.builtin || fields.some((f) => f.id === c.fieldId && !f.archivedAt))
      ),
    [list.columns, fields]
  );
  const hasAggregations = visibleColumns.some((column) => column.aggregation !== 'none');
  const columns = useMemo(
    () =>
      HELPER.columns(
        visibleColumns.map((column) =>
          HELPER.display({
            id: column.id,
            header: column.builtin
              ? BUILTIN_LABELS[column.builtin]
              : (fields.find((f) => f.id === column.fieldId)?.name ?? t('m327')),
            size: column.width ?? defaultWidth(column, fields),
            minSize: 40,
            maxSize: 1200,
            cell: TaskCellRenderer,
          })
        )
      ),
    [visibleColumns, fields]
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const [availableWidth, setAvailableWidth] = useState(0);
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setAvailableWidth(Math.floor(entry.contentRect.width))
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [result.isSuccess, isMobile]);
  const sizing = useMemo(() => {
    const sizes = Object.fromEntries(
      visibleColumns.map((column) => [column.id, column.width ?? defaultWidth(column, fields)])
    );
    const title = visibleColumns.find((column) => column.builtin === 'title');
    if (title)
      sizes[title.id] = Math.max(
        title.width ?? 140,
        availableWidth -
          60 -
          visibleColumns
            .filter((column) => column.id !== title.id)
            .reduce((sum, column) => sum + sizes[column.id], 0)
      );
    return sizes;
  }, [visibleColumns, fields, availableWidth]);
  const [localSizing, setLocalSizing] = useState<{
    base: ColumnSizingState;
    sizes: ColumnSizingState;
  } | null>(null);
  const currentSizing = localSizing?.base === sizing ? localSizing.sizes : sizing;
  const titleColumn =
    visibleColumns.find((column) => column.builtin === 'title') ?? visibleColumns[0];
  const liveSizing = useRef(currentSizing);
  useLayoutEffect(() => {
    liveSizing.current = currentSizing;
  }, [currentSizing]);
  const initialResizing: columnResizingState = {
    isResizingColumn: false,
    columnSizingStart: [],
    startOffset: null,
    startSize: null,
    deltaOffset: null,
    deltaPercentage: null,
  };
  const [resizing, setResizing] = useState(initialResizing);
  const resizingRef = useRef(resizing);
  const isGrouped = query.groupByStatus !== false;
  const table = useTable({
    features: FEATURES,
    columns,
    data: tree.rows,
    getRowId: (task) => task.id,
    state: { columnSizing: currentSizing, columnResizing: resizing },
    columnResizeMode: 'onChange',
    onColumnSizingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(liveSizing.current) : updater;
      liveSizing.current = Object.fromEntries(
        Object.entries(next).map(([id, width]) => [id, clampWidth(width)])
      );
      setLocalSizing({ base: sizing, sizes: liveSizing.current });
    },
    onColumnResizingChange: (updater) => {
      const previous = resizingRef.current;
      const next = typeof updater === 'function' ? updater(previous) : updater;
      resizingRef.current = next;
      setResizing(next);
      if (previous.isResizingColumn && !next.isResizingColumn) {
        const id = previous.isResizingColumn;
        onResize(id, clampWidth(liveSizing.current[id]));
      }
    },
  });
  const extraWidth = Math.max(
    0,
    availableWidth - table.getAllLeafColumns().reduce((sum, column) => sum + column.getSize(), 60)
  );
  const displaySize = (id: string, width: number) =>
    width + (id === titleColumn?.id ? extraWidth : 0);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const collapsed = list.viewConfig.collapsedStatusIds ?? [];
  const toggleGroup = (statusId: string) => {
    viewChange.mutate({
      id: list.id,
      viewConfig: {
        ...list.viewConfig,
        collapsedStatusIds: collapsed.includes(statusId)
          ? collapsed.filter((id) => id !== statusId)
          : [...collapsed, statusId],
      },
    });
  };
  const visibleTasks = !isGrouped
    ? tree.rows
    : list.statuses.flatMap((status) =>
        collapsed.includes(status.id)
          ? []
          : tree.rows.filter((task) => tree.groupId(task) === status.id)
      );
  const dragTasks = (task: Task) => {
    if (!selection.selected[task.id]) return [task];
    // Include collapsed selected rows, in the same group/sibling order as visible rows.
    const ordered = isGrouped
      ? list.statuses.flatMap((status) => tasks.filter((row) => tree.groupId(row) === status.id))
      : tasks;
    const selected = ordered.filter((row) => selection.selected[row.id]);
    return selected.filter((row) => !row.parentId || !selection.selected[row.parentId]);
  };
  const canDrag = (task: Task) => {
    const moving = dragTasks(task);
    return (
      moving.length > 0 &&
      moving.every((row) => row.parentId === task.parentId) &&
      (!selection.selected[task.id] ||
        Object.values(selection.selected).every((row) => row.listId === list.id))
    );
  };
  const dragEnd = ({ active, over }: DragEndEvent) => {
    setDragCount(0);
    if (!over || actions.isPending || query.sort?.length || selection.isPending) return;
    const task = tasks.find((task) => task.id === active.id);
    if (!task || !canDrag(task)) return;
    const moving = dragTasks(task);
    const ids = moving.map((row) => row.id);
    if (ids.includes(String(over.id))) return;
    const overTask = tasks.find((task) => task.id === over.id);
    if (overTask && overTask.parentId !== task.parentId) return;
    if (task.parentId && !overTask) return;
    const statusId =
      task.parentId || !isGrouped
        ? task.statusId
        : String(over.id).startsWith('group:')
          ? String(over.id).slice(6)
          : overTask?.statusId;
    if (!statusId) return;
    const isCompletionOrder =
      !task.parentId &&
      isOrderedByCompletion(
        query,
        list.statuses.find((status) => status.id === statusId)
      );
    // Dropping inside a completed group changes the status, never the order.
    if (isCompletionOrder && moving.every((row) => row.statusId === statusId)) return;
    const siblings = tasks.filter(
      (row) =>
        row.parentId === task.parentId &&
        (!!task.parentId || !isGrouped || row.statusId === statusId)
    );
    const groupTasks = siblings.filter((row) => !ids.includes(row.id));
    const hoveredIndex = groupTasks.findIndex((row) => row.id === over.id);
    const isMovingDown =
      siblings.some((row) => row.id === task.id) &&
      siblings.findIndex((row) => row.id === task.id) <
        siblings.findIndex((row) => row.id === over.id);
    const targetIndex =
      hoveredIndex < 0 ? groupTasks.length : hoveredIndex + (isMovingDown ? 1 : 0);
    actions.mutate({
      type: 'move',
      id: task.id,
      ids,
      statusId,
      anchor: isCompletionOrder
        ? {}
        : { previousId: groupTasks[targetIndex - 1]?.id, nextId: groupTasks[targetIndex]?.id },
    });
  };
  const selectRow = (task: Task, isRange: boolean) => {
    const anchorIndex = visibleTasks.findIndex(
      (candidate) => candidate.id === selectionAnchor.current
    );
    const index = visibleTasks.findIndex((candidate) => candidate.id === task.id);
    const range =
      isRange && anchorIndex >= 0 && !!selection.selected[selectionAnchor.current ?? '']
        ? visibleTasks.slice(Math.min(anchorIndex, index), Math.max(anchorIndex, index) + 1)
        : [task];
    selection.toggle(range, !selection.selected[task.id]);
    selectionAnchor.current = task.id;
  };
  const updateTask = useCallback(
    (id: string, changes: TaskChanges) => changeTask({ type: 'update', id, changes }),
    [changeTask]
  );
  const cellEnvironment = useMemo(
    () => ({
      list,
      fields,
      tags,
      disabled: isTaskSaving || selection.isPending,
      update: updateTask,
    }),
    [list, fields, tags, isTaskSaving, selection.isPending, updateTask]
  );
  if (result.isPending) return <Loading />;
  if (result.isError || hasMetadataError)
    return (
      <QueryError
        retry={() => {
          void result.refetch();
          retryMetadata();
        }}
      />
    );
  const taskDragProps = {
    accessibility: dragAccessibility(),
    sensors,
    collisionDetection: (args) => {
      const activeTask = tasks.find((task) => task.id === args.active.id);
      return TASK_COLLISIONS({
        ...args,
        droppableContainers: args.droppableContainers.filter((container) => {
          const target = tasks.find((task) => task.id === container.id);
          return target ? target.parentId === activeTask?.parentId : !activeTask?.parentId;
        }),
      });
    },
    onDragStart: ({ active }) => {
      const task = tasks.find((row) => row.id === active.id);
      setDragCount(task ? dragTasks(task).length : 0);
    },
    onDragCancel: () => setDragCount(0),
    onDragEnd: dragEnd,
  } satisfies ComponentProps<typeof DndContext>;
  const dragOverlay = (
    <DragOverlay dropAnimation={null}>
      {dragCount > 0 && (
        <div role="status" className="rounded-md border bg-background px-3 py-2 text-sm shadow-lg">
          {t(dragCount === 1 ? 'dragTaskOne' : 'dragTaskCount', { count: dragCount })}
        </div>
      )}
    </DragOverlay>
  );
  if (isMobile)
    return (
      <SubtaskTreeContext.Provider value={tree}>
        <DndContext {...taskDragProps}>
          {dragOverlay}
          <MobileTaskList
            list={list}
            result={result.data}
            fields={fields}
            tags={tags}
            isSorted={!!query.sort?.length}
            query={query}
            isGrouped={isGrouped}
            canDrag={canDrag}
            isDragSaving={isTaskSaving}
          />
        </DndContext>
      </SubtaskTreeContext.Provider>
    );
  return (
    <SubtaskTreeContext.Provider value={tree}>
      <div>
        <div className="text-muted-foreground mb-3 flex items-center justify-between text-xs">
          <span>{formatTaskCount(result.data.total)}</span>
          <ExpandSubtasks />
        </div>
        {!visibleColumns.length && (
          <p className="text-muted-foreground mb-3 text-xs">{t('m328')} </p>
        )}
        {visibleColumns.length > 0 && (
          <CellEnvironmentContext.Provider value={cellEnvironment}>
            <DndContext {...taskDragProps}>
              {dragOverlay}
              <div ref={containerRef} className="overflow-x-auto rounded-md border">
                <div
                  className="relative"
                  style={{
                    width: table
                      .getAllLeafColumns()
                      .reduce((sum, column) => sum + displaySize(column.id, column.getSize()), 60),
                  }}
                >
                  {resizing.isResizingColumn && (
                    <div
                      data-testid="column-resize-guide"
                      aria-hidden
                      className="pointer-events-none absolute inset-y-0 z-30 w-px bg-primary"
                      style={{
                        left:
                          60 +
                          table
                            .getAllLeafColumns()
                            .slice(
                              0,
                              table
                                .getAllLeafColumns()
                                .findIndex((column) => column.id === resizing.isResizingColumn) + 1
                            )
                            .reduce(
                              (sum, column) => sum + displaySize(column.id, column.getSize()),
                              0
                            ) -
                          1,
                      }}
                    />
                  )}
                  <table
                    className="task-table table-fixed border-collapse text-sm"
                    data-selection-active={tasks.some((task) => !!selection.selected[task.id])}
                    aria-label={t('m329', { v0: list.name })}
                    style={{
                      width: table
                        .getAllLeafColumns()
                        .reduce(
                          (sum, column) => sum + displaySize(column.id, column.getSize()),
                          60
                        ),
                    }}
                  >
                    <colgroup>
                      <col style={{ width: 60 }} />
                      {table.getAllLeafColumns().map((column) => (
                        <col
                          key={column.id}
                          style={{
                            width: displaySize(column.id, column.getSize()),
                          }}
                        />
                      ))}
                    </colgroup>
                    <thead className="bg-muted/40 text-muted-foreground">
                      <tr>
                        <th className="p-0 text-left">
                          <div className="ml-5 flex w-5 justify-center">
                            <Checkbox
                              className="after:-inset-x-0.5"
                              aria-label={t('m330', { v0: list.name })}
                              disabled={selection.isPending || !visibleTasks.length}
                              checked={
                                visibleTasks.length > 0 &&
                                visibleTasks.every((task) => selection.selected[task.id])
                                  ? true
                                  : visibleTasks.some((task) => selection.selected[task.id])
                                    ? 'indeterminate'
                                    : false
                              }
                              onCheckedChange={(checked) =>
                                selection.toggle(visibleTasks, checked === true)
                              }
                            />
                          </div>
                        </th>
                        {table.getHeaderGroups()[0]?.headers.map((header) => {
                          const config = visibleColumns.find(
                            (column) => column.id === header.column.id
                          );
                          const sortColumn = config?.builtin ?? config?.fieldId;
                          const currentSort = query.sort?.find(
                            (sort) => sort.column === sortColumn
                          );
                          return (
                            <th
                              key={header.id}
                              aria-label={String(header.column.columnDef.header)}
                              aria-sort={
                                currentSort?.direction === 'asc'
                                  ? 'ascending'
                                  : currentSort
                                    ? 'descending'
                                    : 'none'
                              }
                              className="group/header relative h-10 border-r border-border/60 px-3 text-left text-[11px] font-medium last:border-r-0"
                            >
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    className={`flex w-full items-center gap-1 py-1 ${fields.some((field) => field.id === config?.fieldId && ['number', 'currency', 'formula'].includes(field.type)) ? 'justify-end text-right' : 'text-left'}`}
                                    aria-label={t('m332', { v0: header.column.columnDef.header })}
                                    onClick={() => {
                                      if (!sortColumn) return;
                                      setQuery({
                                        ...query,
                                        sort:
                                          currentSort?.direction === 'desc'
                                            ? []
                                            : [
                                                {
                                                  column: sortColumn,
                                                  direction: currentSort ? 'desc' : 'asc',
                                                },
                                              ],
                                      });
                                    }}
                                  >
                                    <span className="line-clamp-2 break-words whitespace-normal">
                                      <table.FlexRender header={header} />
                                    </span>
                                    {currentSort?.direction === 'asc'
                                      ? ' ↑'
                                      : currentSort
                                        ? ' ↓'
                                        : ''}
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent>
                                  {String(header.column.columnDef.header)}
                                </TooltipContent>
                              </Tooltip>
                              {header.column.getCanResize() && (
                                <div
                                  role="separator"
                                  aria-orientation="vertical"
                                  aria-label={t('m333', { v0: header.column.columnDef.header })}
                                  tabIndex={0}
                                  data-resizing={header.column.getIsResizing()}
                                  onDoubleClick={(event) => {
                                    const th = event.currentTarget.closest('th');
                                    const tableElement = th?.closest('table');
                                    if (!th || !tableElement) return;
                                    const canvas = document.createElement('canvas');
                                    const context = canvas.getContext('2d');
                                    if (!context) return;
                                    let width = defaultWidth(config!, fields);
                                    for (const row of tableElement.rows) {
                                      if (row.cells.length !== visibleColumns.length + 1) continue;
                                      const cell = row.cells[th.cellIndex];
                                      context.font =
                                        getComputedStyle(cell).font || '13px sans-serif';
                                      width = Math.max(
                                        width,
                                        context.measureText(cell.textContent?.trim() ?? '').width +
                                          40
                                      );
                                    }
                                    onResize(header.column.id, clampWidth(width));
                                  }}
                                  onMouseDown={header.getResizeHandler()}
                                  onTouchStart={header.getResizeHandler()}
                                  onKeyDown={(e) => {
                                    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                                      e.preventDefault();
                                      onResize(
                                        header.column.id,
                                        Math.max(
                                          40,
                                          Math.min(
                                            1200,
                                            header.column.getSize() +
                                              (e.key === 'ArrowRight' ? 20 : -20)
                                          )
                                        )
                                      );
                                    }
                                  }}
                                  className="absolute right-0 top-0 z-20 h-full w-2 cursor-col-resize touch-none select-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:bg-primary after:opacity-0 hover:after:opacity-100 focus:after:opacity-100 group-hover/header:after:opacity-40 data-[resizing=true]:after:opacity-100"
                                />
                              )}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    {!isGrouped && (
                      <tbody data-testid="flat-task-body">
                        <SortableContext
                          items={table.getRowModel().rows.map((row) => row.id)}
                          strategy={verticalListSortingStrategy}
                        >
                          {table.getRowModel().rows.map((row) => (
                            <SortableTaskRow
                              key={row.id}
                              row={row}
                              titleColumnId={titleColumn?.id}
                              disabled={
                                actions.isPending ||
                                selection.isPending ||
                                !!query.sort?.length ||
                                !canDrag(row.original)
                              }
                              isSelected={!!selection.selected[row.id]}
                              select={(isRange) => selectRow(row.original, isRange)}
                            />
                          ))}
                        </SortableContext>
                        {list.statuses[0] && (
                          <AddTaskRow
                            status={list.statuses[0]}
                            colSpan={visibleColumns.length + 1}
                            disabled={actions.isPending || selection.isPending}
                            create={(title) =>
                              actions.mutateAsync({
                                type: 'create',
                                title,
                                statusId: list.statuses[0].id,
                                temporaryId: crypto.randomUUID(),
                              })
                            }
                          />
                        )}
                      </tbody>
                    )}
                    {isGrouped &&
                      list.statuses.map((status) => {
                        const rows = table
                          .getRowModel()
                          .rows.filter((row) => tree.groupId(row.original) === status.id);
                        const isCollapsed = collapsed.includes(status.id);
                        const groupAggregate = result.data.aggregates.byStatus[status.id];
                        return (
                          <GroupBody
                            key={status.id}
                            status={status}
                            header={
                              <td
                                colSpan={visibleColumns.length + 1}
                                className="group/row h-10 p-0"
                              >
                                <div className="flex items-center pl-5">
                                  <div className="gutter-control flex w-5 shrink-0 justify-center">
                                    <Checkbox
                                      className="after:-inset-x-0.5"
                                      aria-label={t('m196', { v0: status.name })}
                                      disabled={selection.isPending || !rows.length}
                                      checked={
                                        rows.length > 0 &&
                                        rows.every((row) => selection.selected[row.id])
                                          ? true
                                          : rows.some((row) => selection.selected[row.id])
                                            ? 'indeterminate'
                                            : false
                                      }
                                      onCheckedChange={(checked) =>
                                        selection.toggle(
                                          rows.map((row) => row.original),
                                          checked === true
                                        )
                                      }
                                    />
                                  </div>
                                  <button
                                    className="flex items-center gap-2 rounded py-1 text-xs font-medium"
                                    aria-label={t('m195', { v0: status.name })}
                                    aria-expanded={!isCollapsed}
                                    disabled={isViewSaving}
                                    onClick={() => void toggleGroup(status.id)}
                                  >
                                    <ChevronDown
                                      className={`text-muted-foreground mx-1 size-3 transition-transform ${isCollapsed ? '-rotate-90' : ''}`}
                                    />
                                    <span
                                      className="size-2 rounded-full"
                                      style={{ background: colorValue(status.color) }}
                                    />
                                    <span>{status.name}</span>
                                    <span className="text-muted-foreground ml-1 font-normal tabular-nums">
                                      {formatCount(groupAggregate?.count ?? 0)}
                                    </span>
                                    <span className="text-muted-foreground ml-1 text-[10px] font-normal">
                                      {status.category === 'completed' ? t('m153') : ''}
                                    </span>
                                  </button>
                                </div>
                              </td>
                            }
                          >
                            {!isCollapsed && (
                              <Fragment>
                                <SortableContext
                                  items={rows.map((row) => row.id)}
                                  strategy={verticalListSortingStrategy}
                                >
                                  {rows.map((row) => (
                                    <SortableTaskRow
                                      key={row.id}
                                      row={row}
                                      titleColumnId={titleColumn?.id}
                                      disabled={
                                        actions.isPending ||
                                        selection.isPending ||
                                        !!query.sort?.length ||
                                        !canDrag(row.original)
                                      }
                                      isSelected={!!selection.selected[row.id]}
                                      select={(isRange) => selectRow(row.original, isRange)}
                                    />
                                  ))}
                                </SortableContext>
                                <AddTaskRow
                                  status={status}
                                  colSpan={visibleColumns.length + 1}
                                  disabled={actions.isPending || selection.isPending}
                                  create={(title) =>
                                    actions.mutateAsync({
                                      type: 'create',
                                      title,
                                      statusId: status.id,
                                      temporaryId: crypto.randomUUID(),
                                    })
                                  }
                                />
                                {hasAggregations && (
                                  <TotalsRow
                                    columns={visibleColumns}
                                    fields={fields}
                                    values={groupAggregate?.values ?? {}}
                                    label={t('m201', { v0: status.name })}
                                  />
                                )}
                              </Fragment>
                            )}
                          </GroupBody>
                        );
                      })}
                    {hasAggregations && (
                      <tfoot>
                        <TotalsRow
                          columns={visibleColumns}
                          fields={fields}
                          values={result.data.aggregates.total}
                          label={t('m202')}
                          overall
                        />
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
            </DndContext>
          </CellEnvironmentContext.Provider>
        )}
      </div>
    </SubtaskTreeContext.Provider>
  );
}
