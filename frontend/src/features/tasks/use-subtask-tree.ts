import { createContext, useContext, useMemo, useState } from 'react';
import type { Task } from '@/lib/types';

function readExpanded(listId: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(`panda-subtasks:${listId}`) ?? '[]');
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
export function useSubtaskTree(listId: string, tasks: Task[]) {
  const [state, setState] = useState(() => ({ listId, ids: readExpanded(listId) }));
  const [adding, setAdding] = useState<string | null>(null);
  return useMemo(() => {
    const expanded = state.listId === listId ? state.ids : readExpanded(listId);
    const setExpanded = (ids: string[]) => {
      setState({ listId, ids });
      try {
        localStorage.setItem(`panda-subtasks:${listId}`, JSON.stringify(ids));
      } catch {
        /* Storage may be unavailable. */
      }
    };
    const byId = new Map(tasks.map((task) => [task.id, task]));
    const children = new Map<string, Task[]>();
    for (const task of tasks) {
      if (!task.parentId) continue;
      const siblings = children.get(task.parentId) ?? [];
      siblings.push(task);
      children.set(task.parentId, siblings);
    }
    const isNested = (task: Task) => !!task.parentId && byId.has(task.parentId);
    const roots = tasks.filter((task) => !isNested(task));
    const expandedIds = new Set(expanded);
    const rows = roots.flatMap((task) => [
      task,
      ...(expandedIds.has(task.id) ? (children.get(task.id) ?? []) : []),
    ]);
    const allExpanded = tasks
      .filter((task) => task.subtaskCount > 0)
      .every((task) => expanded.includes(task.id));
    return {
      rows,
      tasks,
      expanded,
      adding,
      isNested,
      groupId: (task: Task) =>
        (task.parentId ? byId.get(task.parentId)?.statusId : undefined) ?? task.statusId,
      toggle: (id: string) =>
        setExpanded(
          expanded.includes(id) ? expanded.filter((value) => value !== id) : [...expanded, id]
        ),
      toggleAll: () =>
        setExpanded(
          allExpanded ? [] : tasks.filter((task) => task.subtaskCount > 0).map((task) => task.id)
        ),
      allExpanded,
      add: (id: string) => {
        setAdding(id);
        if (!expanded.includes(id)) setExpanded([...expanded, id]);
      },
      finishAdd: () => setAdding(null),
    };
  }, [listId, tasks, state, adding]);
}
export const SubtaskTreeContext = createContext<ReturnType<typeof useSubtaskTree> | null>(null);
export const useSubtaskContext = () => useContext(SubtaskTreeContext);
