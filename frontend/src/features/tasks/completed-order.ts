import type { Status, Task, TaskQuery } from '@/lib/types';

// Completed groups follow the completion date, so their manual order is neither shown nor editable.
export function isOrderedByCompletion(query: TaskQuery, status: Status | undefined): boolean {
  return query.groupByStatus !== false && !query.sort?.length && status?.category === 'completed';
}

// Lists the rows of completed groups from the most recently completed, each followed by its subtasks.
// Rows of the other groups keep their order.
export function orderCompletedTasks(tasks: Task[], statuses: Status[], query: TaskQuery): Task[] {
  const completed = new Set(
    statuses.filter((status) => isOrderedByCompletion(query, status)).map((status) => status.id)
  );
  if (!completed.size) return tasks;
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const rootOf = (task: Task) => (task.parentId ? byId.get(task.parentId) : undefined) ?? task;
  const blocks = new Map<string, Task[]>();
  const others: Task[] = [];
  for (const task of tasks) {
    const root = rootOf(task);
    if (!completed.has(root.statusId)) {
      others.push(task);
      continue;
    }
    const block = blocks.get(root.id) ?? [root];
    if (task !== root) block.push(task);
    blocks.set(root.id, block);
  }
  // A task being completed has no date until the server responds: it is the most recent one.
  const time = (task: Task) => (task.completedAt ? Date.parse(task.completedAt) : Infinity);
  const ordered = [...blocks.values()].sort(([a], [b]) => {
    const [first, second] = [time(a), time(b)];
    return first === second ? 0 : second - first;
  });
  return [...others, ...ordered.flat()];
}
