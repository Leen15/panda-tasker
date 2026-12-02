import type { EntityManager, EntityTarget, ObjectLiteral } from 'typeorm';
import { AppBadRequestException } from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';
import { positionBetween } from '../utils/position.js';

type Positioned = ObjectLiteral & { id: string; position: string };

export type MoveAnchor = { previousId?: string | null; nextId?: string | null };

// Computes a new position inside a scope (e.g. all tasks of a list).
// previousId wins: the row lands immediately after it in the full, unfiltered order,
// so rows hidden by filters never end up between the moved row and its anchor.
export async function positionForMove<T extends Positioned>(
  manager: EntityManager,
  entity: EntityTarget<T>,
  scope: Record<string, unknown>,
  anchor: MoveAnchor,
  movingId?: string
): Promise<string> {
  const repo = manager.getRepository(entity);
  const alias = 'row';
  const base = () => {
    const qb = repo.createQueryBuilder(alias);
    for (const [key, value] of Object.entries(scope)) {
      if (value === null) qb.andWhere(`${alias}.${key} IS NULL`);
      else qb.andWhere(`${alias}.${key} = :${key}`, { [key]: value });
    }
    if (movingId) qb.andWhere(`${alias}.id <> :movingId`, { movingId });
    return qb;
  };
  const load = async (id: string) => {
    const row = await base().andWhere(`${alias}.id = :anchorId`, { anchorId: id }).getOne();
    if (!row)
      throw new AppBadRequestException(
        ErrorCode.POSITION_ANCHOR_INVALID,
        'Anchor row not found in scope'
      );
    return row;
  };

  if (anchor.previousId) {
    const previous = await load(anchor.previousId);
    const following = await base()
      .andWhere(`${alias}.position > :position`, { position: previous.position })
      .orderBy(`${alias}.position`, 'ASC')
      .getOne();
    return positionBetween(previous.position, following?.position ?? null);
  }
  if (anchor.nextId) {
    const next = await load(anchor.nextId);
    const preceding = await base()
      .andWhere(`${alias}.position < :position`, { position: next.position })
      .orderBy(`${alias}.position`, 'DESC')
      .getOne();
    return positionBetween(preceding?.position ?? null, next.position);
  }
  return positionAtEnd(manager, entity, scope, movingId);
}

export async function positionAtEnd<T extends Positioned>(
  manager: EntityManager,
  entity: EntityTarget<T>,
  scope: Record<string, unknown>,
  excludeId?: string
): Promise<string> {
  const qb = manager
    .getRepository(entity)
    .createQueryBuilder('row')
    .select('MAX(row.position)', 'max');
  for (const [key, value] of Object.entries(scope))
    if (value === null) qb.andWhere(`row.${key} IS NULL`);
    else qb.andWhere(`row.${key} = :${key}`, { [key]: value });
  if (excludeId) qb.andWhere('row.id <> :excludeId', { excludeId });
  const result = await qb.getRawOne<{ max: string | null }>();
  return positionBetween(result?.max ?? null, null);
}
