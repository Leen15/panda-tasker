import { StatusCategory } from '../../models/list-status.entity.js';
import type { ClickupStatus, ListMapping, SnapshotList } from './types.js';

export function mappedStatus(status: ClickupStatus, mapping: ListMapping) {
  const overrides = mapping.statusMapping ?? {};
  const key = [status.id ?? '', status.status, '*'].find((key) => Object.hasOwn(overrides, key));
  const override = key === undefined ? {} : overrides[key];
  return {
    override,
    name: override.name ?? status.status,
    category:
      override.category === 'completed' ||
      (!override.category && ['closed', 'done'].includes(status.type ?? ''))
        ? StatusCategory.COMPLETED
        : StatusCategory.ACTIVE,
    color: override.color ?? status.color ?? 'slate',
  };
}

export function sourceStatuses(selected: SnapshotList, excludeSubtasks: boolean): ClickupStatus[] {
  const statuses = [...(selected.source.statuses ?? [])].sort(
    (a, b) => (a.orderindex ?? 0) - (b.orderindex ?? 0)
  );
  for (const { task } of selected.tasks) {
    if (excludeSubtasks && task.parent) continue;
    if (
      !statuses.some(
        (status) => (status.id ?? status.status) === (task.status.id ?? task.status.status)
      )
    )
      statuses.push(task.status);
  }
  return statuses;
}

// Untargeted local defaults precede mapped statuses within their current category.
export function orderStatuses<T extends { id: string; category: StatusCategory }>(
  current: T[],
  mappedIds: string[]
): T[] {
  const mapped = [...new Set(mappedIds)];
  const ordered = [
    ...current.filter((status) => !mapped.includes(status.id)),
    ...mapped.flatMap((id) => current.filter((status) => status.id === id)),
  ];
  return [StatusCategory.ACTIVE, StatusCategory.COMPLETED].flatMap((category) =>
    ordered.filter((status) => status.category === category)
  );
}
