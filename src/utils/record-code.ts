export const PROJECT_CODE_FORMAT = /^[a-z][a-z0-9]{0,5}$/i;
const TASK_CODE_FORMAT = /^([a-z][a-z0-9]{0,5})-([1-9][0-9]{0,18})$/i;

export function readTaskCode(reference: string): { prefix: string; number: string } | null {
  const match = TASK_CODE_FORMAT.exec(reference.trim());
  if (!match || BigInt(match[2]) > 9223372036854775807n) return null;
  return { prefix: match[1].toUpperCase(), number: match[2] };
}

export function projectCodeCandidate(name: string, attempt: number): string {
  const base =
    name
      .normalize('NFKD')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .replace(/^[0-9]+/, '') || 'PRJ';
  const suffix = attempt === 1 ? '' : String(attempt);
  return base.slice(0, 6 - suffix.length) + suffix;
}
