import { UserAvatar } from '../users/user-avatar';
import { formatCount } from '@/lib/format';
import { tagStyle } from '@/lib/format';
import { CompactSelect } from '../shared/compact-select';
import { t } from '@/lib/i18n';
import { useMembers } from '../users/queries';
import { SelectionContext } from './task-selection';
import { errorMessage } from '@/lib/error-message';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { keys } from '@/lib/query-client';
import { acquireMutationLock } from '@/lib/mutation-lock';
import type { BulkAction, Task, TaskDetail, TaskQueryResult } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useLists, useProjects } from '../workspace/queries';

const ACTIONS = {
  get set_status() {
    return t('m225');
  },
  get add_assignees() {
    return t('m226');
  },
  get remove_assignees() {
    return t('m227');
  },
  get add_tags() {
    return t('m228');
  },
  get remove_tags() {
    return t('m229');
  },
  get move() {
    return t('m230');
  },
  get duplicate() {
    return t('m231');
  },
  get archive() {
    return t('m232');
  },
} as const;
export function SelectionScope({
  projectId,
  children,
}: {
  projectId: string;
  children: ReactNode;
}) {
  const [storedSelection, setSelected] = useState<Record<string, Task>>({});
  const [operation, setOperation] = useState<BulkAction['type'] | null>(null);
  const [statusByList, setStatusByList] = useState<Record<string, string>>({});
  const [targetProjectId, setTargetProjectId] = useState(projectId);
  const [targetListId, setTargetListId] = useState('');
  const [targetStatusId, setTargetStatusId] = useState('');
  const members = useMembers(projectId);
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const client = useQueryClient();
  const lists = useLists(projectId);
  const projects = useProjects();
  const targetLists = useLists(operation === 'move' ? targetProjectId : '');
  const tags = useQuery({
    queryKey: keys.tags(projectId),
    queryFn: ({ signal }) => api.tags(projectId, signal),
  });
  const selected = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(storedSelection).filter(([, task]) =>
          lists.data?.some((list) => list.id === task.listId)
        )
      ),
    [storedSelection, lists.data]
  );
  const reconcile = useCallback((listId: string, rows: Task[]) => {
    const byId = new Map(rows.map((task) => [task.id, task]));
    setSelected((previous) => {
      let hasChanges = false;
      const next = Object.fromEntries(
        Object.entries(previous).flatMap(([id, task]) => {
          if (task.listId !== listId) return [[id, task]];
          const fresh = byId.get(id);
          if (fresh !== task) hasChanges = true;
          return fresh ? [[id, fresh]] : [];
        })
      );
      return hasChanges ? next : previous;
    });
  }, []);
  const tasks = Object.values(selected);
  const involvedLists =
    lists.data?.filter((list) => tasks.some((task) => task.listId === list.id)) ?? [];
  const targetList = targetLists.data?.find((list) => list.id === targetListId);
  const bulk = useMutation({
    mutationKey: ['bulk', projectId],
    mutationFn: ({ ids, action }: { ids: string[]; action: BulkAction }) => api.bulk(ids, action),
    onMutate: async ({ ids, action }) => {
      const listIds = [
        ...new Set([
          ...tasks.map((task) => task.listId),
          ...(action.type === 'move' ? [action.listId] : []),
        ]),
      ].sort();
      const releases: (() => void)[] = [];
      try {
        for (const id of listIds) releases.push(await acquireMutationLock(`list-${id}`));
        for (const id of listIds) await client.cancelQueries({ queryKey: keys.tasks(id) });
        for (const id of ids) await client.cancelQueries({ queryKey: keys.task(id) });
        const snapshots = listIds.flatMap((id) =>
          client.getQueriesData<TaskQueryResult>({ queryKey: keys.tasks(id) })
        );
        const details = ids.map(
          (id) => [id, client.getQueryData<TaskDetail>(keys.task(id))] as const
        );
        const optimistic = <T extends Task>(task: T): T => {
          if (!ids.includes(task.id)) return task;
          if (action.type === 'set_status')
            return {
              ...task,
              statusId: action.statusByList?.[task.listId] ?? action.statusId ?? task.statusId,
            };
          if (action.type === 'add_assignees')
            return {
              ...task,
              assigneeIds: [...new Set([...task.assigneeIds, ...action.assigneeIds])],
            };
          if (action.type === 'remove_assignees')
            return {
              ...task,
              assigneeIds: task.assigneeIds.filter((id) => !action.assigneeIds.includes(id)),
            };
          if (action.type === 'add_tags')
            return { ...task, tagIds: [...new Set([...task.tagIds, ...action.tagIds])] };
          if (action.type === 'remove_tags')
            return { ...task, tagIds: task.tagIds.filter((id) => !action.tagIds.includes(id)) };
          return task;
        };
        for (const id of listIds)
          client.setQueriesData<TaskQueryResult>({ queryKey: keys.tasks(id) }, (previous) =>
            previous
              ? {
                  ...previous,
                  tasks: previous.tasks
                    .filter((task) => action.type !== 'archive' || !ids.includes(task.id))
                    .map(optimistic),
                }
              : previous
          );
        for (const [id, detail] of details)
          if (detail) client.setQueryData(keys.task(id), optimistic(detail));
        return { snapshots, details, listIds, releases };
      } catch (error) {
        releases.reverse().forEach((release) => release());
        throw error;
      }
    },
    onError: async (_error, _input, context) => {
      for (const [key, value] of context?.snapshots ?? []) client.setQueryData(key, value);
      for (const [id, value] of context?.details ?? [])
        if (value) client.setQueryData(keys.task(id), value);
      await Promise.all(
        (context?.listIds ?? []).map((id) =>
          client.invalidateQueries({
            queryKey: keys.tasks(id),
            predicate: (query) => query.state.data === undefined,
          })
        )
      );
    },
    onSuccess: async (result, { ids, action }, context) => {
      const changedIds = [
        ...new Set([...ids, ...result.tasks.map((task) => task.id), ...result.deletedIds]),
      ];
      const parentIds = [
        ...new Set([...tasks, ...result.tasks].flatMap((task) => task.parentId ?? [])),
      ];
      setSelected({});
      setOperation(null);
      toast.success(t('m233', { v0: ids.length }));
      await Promise.all([
        ...(action.type === 'move'
          ? [
              client.invalidateQueries({ queryKey: keys.overview }),
              client.invalidateQueries({ queryKey: keys.fields(targetProjectId) }),
              client.invalidateQueries({ queryKey: keys.tags(targetProjectId) }),
              client.invalidateQueries({ queryKey: keys.lists(targetProjectId) }),
            ]
          : []),
        ...(context?.listIds ?? []).map((id) =>
          client.invalidateQueries({ queryKey: keys.tasks(id) })
        ),
        ...parentIds.map((id) => client.invalidateQueries({ queryKey: keys.task(id) })),
        ...changedIds.flatMap((id) => [
          client.invalidateQueries({ queryKey: keys.task(id) }),
          client.invalidateQueries({ queryKey: keys.activity(id) }),
        ]),
      ]);
    },
    onSettled: (_result, _error, _input, context) =>
      context?.releases.reverse().forEach((release) => release()),
  });
  const toggle = useCallback(
    (rows: Task[], isSelected: boolean) => {
      if (bulk.isPending) return;
      setSelected((previous) => {
        const next = { ...previous };
        for (const task of rows) {
          if (isSelected) next[task.id] = task;
          else delete next[task.id];
        }
        if (Object.keys(next).length > 500) {
          toast.error(t('m234'), { id: 'bulk-selection-limit' });
          return previous;
        }
        return next;
      });
    },
    [bulk.isPending]
  );
  const selectionValue = useMemo(
    () => ({ selected, toggle, reconcile, isPending: bulk.isPending }),
    [selected, toggle, reconcile, bulk.isPending]
  );
  const submit = () => {
    if (!operation) return;
    let action: BulkAction;
    if (operation === 'set_status')
      action =
        involvedLists.length > 1
          ? { type: operation, statusByList }
          : { type: operation, statusId: statusByList[involvedLists[0]?.id] };
    else if (operation === 'move')
      action = { type: operation, listId: targetListId, statusId: targetStatusId };
    else if (operation === 'add_tags' || operation === 'remove_tags')
      action = { type: operation, tagIds };
    else if (operation === 'add_assignees' || operation === 'remove_assignees')
      action = { type: operation, assigneeIds };
    else action = { type: operation };
    bulk.mutate({ ids: tasks.map((task) => task.id), action });
  };
  const isValid =
    operation === 'set_status'
      ? involvedLists.length > 0 && involvedLists.every((list) => statusByList[list.id])
      : operation === 'move'
        ? !!targetList && !!targetStatusId && !targetLists.isError && !projects.isError
        : operation === 'add_tags' || operation === 'remove_tags'
          ? tagIds.length > 0
          : operation === 'add_assignees' || operation === 'remove_assignees'
            ? assigneeIds.length > 0
            : true;
  return (
    <SelectionContext.Provider value={selectionValue}>
      {tasks.length > 0 && (
        <div
          role="toolbar"
          aria-label={t('m235')}
          className="bulk-toolbar sticky top-2 z-30 mb-4 flex flex-wrap items-center gap-2 rounded-lg border bg-background p-3 shadow-md"
        >
          <strong className="mr-2 text-xs">
            {formatCount(tasks.length)} {tasks.length === 1 ? t('selectedOne') : t('selectedMany')}
          </strong>
          {Object.entries(ACTIONS).map(([type, label]) => (
            <Button
              key={type}
              size="sm"
              variant="outline"
              disabled={bulk.isPending}
              onClick={() => {
                setOperation(type as BulkAction['type']);
                setStatusByList({});
                setTargetProjectId(projectId);
                setTargetListId('');
                setTargetStatusId('');
                setTagIds([]);
                setAssigneeIds([]);
                bulk.reset();
              }}
            >
              {label}
            </Button>
          ))}
          <Button
            size="sm"
            variant="ghost"
            disabled={bulk.isPending}
            onClick={() => setSelected({})}
          >
            {t('m236')}{' '}
          </Button>
          {bulk.isPending && <span role="status">{t('m050')}</span>}
        </div>
      )}
      {children}
      <Dialog
        open={operation !== null}
        onOpenChange={(open) => {
          if (!open && !bulk.isPending) setOperation(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{operation ? ACTIONS[operation] : t('m237')}</DialogTitle>
            <DialogDescription>
              {formatCount(tasks.length)} {t('m238')}{' '}
            </DialogDescription>
          </DialogHeader>
          {operation === 'set_status' && (
            <div className="space-y-3">
              {involvedLists.length > 1 && <p className="text-sm">{t('m239')} </p>}
              {involvedLists.map((list) => (
                <label key={list.id} className="grid gap-1 text-sm">
                  {list.name}
                  <CompactSelect
                    aria-label={t('m240', { v0: list.name })}
                    className="compact-select"
                    value={statusByList[list.id] ?? ''}
                    onChange={(event) =>
                      setStatusByList({ ...statusByList, [list.id]: event.target.value })
                    }
                  >
                    <option value="">{t('m241')}</option>
                    {list.statuses.map((status) => (
                      <option key={status.id} value={status.id}>
                        {status.name}
                      </option>
                    ))}
                  </CompactSelect>
                </label>
              ))}
            </div>
          )}
          {(operation === 'add_tags' || operation === 'remove_tags') && (
            <div className="space-y-2">
              {tags.isError ? (
                <p role="alert">{t('m242')}</p>
              ) : tags.data?.length === 0 ? (
                <p>{t('m243')}</p>
              ) : (
                tags.data?.map((tag) => (
                  <label key={tag.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={tagIds.includes(tag.id)}
                      onCheckedChange={(checked) =>
                        setTagIds(
                          checked ? [...tagIds, tag.id] : tagIds.filter((id) => id !== tag.id)
                        )
                      }
                    />
                    <span className="tag-pill" style={tagStyle(tag.color)}>
                      {tag.name}
                    </span>
                  </label>
                ))
              )}
            </div>
          )}
          {(operation === 'add_assignees' || operation === 'remove_assignees') && (
            <div className="max-h-72 overflow-y-auto">
              {members.data?.map((u) => (
                <label key={u.id} className="flex min-h-11 items-center gap-3">
                  <Checkbox
                    checked={assigneeIds.includes(u.id)}
                    onCheckedChange={(v) =>
                      setAssigneeIds(
                        v ? [...assigneeIds, u.id] : assigneeIds.filter((id) => id !== u.id)
                      )
                    }
                  />
                  <UserAvatar userId={u.id} name={u.name} />
                  {u.name}
                </label>
              ))}
            </div>
          )}
          {operation === 'move' && (
            <div className="grid gap-3">
              <label>
                {t('m304')}
                <CompactSelect
                  aria-label={t('m304')}
                  value={targetProjectId}
                  disabled={bulk.isPending || projects.isPending || projects.isError}
                  onChange={(event) => {
                    setTargetProjectId(event.target.value);
                    setTargetListId('');
                    setTargetStatusId('');
                  }}
                >
                  {projects.data?.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </CompactSelect>
              </label>
              {(projects.isError || targetLists.isError) && (
                <Button
                  variant="outline"
                  onClick={() => {
                    void projects.refetch();
                    void targetLists.refetch();
                  }}
                >
                  {t('m052')}
                </Button>
              )}
              <label>
                {t('m244')}{' '}
                <CompactSelect
                  aria-label={t('m244')}
                  disabled={bulk.isPending || targetLists.isPending || targetLists.isError}
                  className="compact-select w-full"
                  value={targetListId}
                  onChange={(event) => {
                    setTargetListId(event.target.value);
                    setTargetStatusId('');
                  }}
                >
                  <option value="">{t('m245')}</option>
                  {targetLists.data
                    ?.filter((list) => involvedLists.length > 1 || list.id !== involvedLists[0]?.id)
                    .map((list) => (
                      <option key={list.id} value={list.id}>
                        {list.name}
                      </option>
                    ))}
                </CompactSelect>
              </label>
              <label>
                {t('m246')}{' '}
                <CompactSelect
                  aria-label={t('m246')}
                  className="compact-select w-full"
                  disabled={!targetList}
                  value={targetStatusId}
                  onChange={(event) => setTargetStatusId(event.target.value)}
                >
                  <option value="">{t('m241')}</option>
                  {targetList?.statuses.map((status) => (
                    <option key={status.id} value={status.id}>
                      {status.name}
                    </option>
                  ))}
                </CompactSelect>
              </label>
            </div>
          )}
          {operation === 'archive' && <p>{t('m247')}</p>}
          {operation === 'duplicate' && <p>{t('m248')}</p>}
          {bulk.isError && (
            <p role="alert" className="text-destructive text-sm">
              {bulk.error instanceof ApiError ? `${bulk.error.errorCode}: ` : ''}
              {errorMessage(bulk.error)}
            </p>
          )}
          <Button disabled={!isValid || bulk.isPending} onClick={submit}>
            {bulk.isPending ? t('m050') : t('m249')}
          </Button>
        </DialogContent>
      </Dialog>
    </SelectionContext.Provider>
  );
}
