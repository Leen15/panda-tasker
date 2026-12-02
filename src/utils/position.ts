import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

// Fractional keys keep manual order stable: moving one row rewrites only that row.
export function positionBetween(before: string | null, after: string | null): string {
  return generateKeyBetween(before, after);
}

export function positionsAfter(last: string | null, count: number): string[] {
  return generateNKeysBetween(last, null, count);
}
