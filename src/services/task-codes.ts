import { type EntityManager } from 'typeorm';
import { readTaskCode } from '../utils/record-code.js';

export async function findTaskIdByCode(manager: EntityManager, reference: string) {
  const code = readTaskCode(reference);
  if (!code) return undefined;
  const [row]: { task_id: string }[] = await manager.query(
    `SELECT tc.task_id FROM project_codes pc JOIN task_codes tc ON tc.project_id = pc.project_id
     WHERE pc.code = $1 AND tc.number = $2::bigint`,
    [code.prefix, code.number]
  );
  return row?.task_id;
}

export async function assignTaskCodes(
  manager: EntityManager,
  projectId: string,
  taskIds: string[]
): Promise<void> {
  if (!taskIds.length) return;
  // Keep the lock order consistent with assignee changes and container moves.
  await manager.query('SELECT pg_advisory_xact_lock(62106002)');
  await manager.query(
    'UPDATE task_codes SET is_current = false WHERE is_current AND task_id = ANY($1::uuid[])',
    [taskIds]
  );
  await manager.query(
    `WITH counter AS (
       UPDATE projects SET last_task_number = last_task_number + $2::bigint
       WHERE id = $1 RETURNING last_task_number
     )
     INSERT INTO task_codes (project_id, number, task_id, is_current)
     SELECT $1, counter.last_task_number - $2::bigint + tasks.ordinality, tasks.task_id, true
     FROM counter CROSS JOIN unnest($3::uuid[]) WITH ORDINALITY AS tasks(task_id, ordinality)`,
    [projectId, taskIds.length, taskIds]
  );
}
