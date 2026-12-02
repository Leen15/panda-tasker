import { destinationKey, orderedSources } from './layout.js';
import type { ClickupTask, ImportConfig, ImportSnapshot } from './types.js';

// Resolve from the complete snapshot so mapping order cannot hide a parent.
export function subtaskParents(
  config: ImportConfig,
  snapshot: ImportSnapshot,
  warn: (message: string) => void
): Map<string, string | null> {
  const sources = new Map<string, { task: ClickupTask; destination: string }>();
  for (const selected of orderedSources(config, snapshot.lists))
    for (const { task } of selected.tasks)
      sources.set(task.id, { task, destination: destinationKey(selected.mapping) });
  const parents = new Map<string, string | null>();
  for (const [id, { task, destination }] of sources) {
    if (!task.parent || (config.subtasks ?? 'nest') !== 'nest') {
      parents.set(id, null);
      continue;
    }
    const parent = sources.get(task.parent);
    if (!parent || parent.task.parent || parent.destination !== destination) {
      warn(
        `task ${id}: subtask fallback to flatten; parent ${task.parent} missing, excluded, nested or in a different destination list`
      );
      parents.set(id, null);
      continue;
    }
    parents.set(id, task.parent);
  }
  return parents;
}
