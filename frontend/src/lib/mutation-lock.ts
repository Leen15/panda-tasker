const MUTATION_LOCKS = new Map<string, Promise<void>>();

// Mutation scopes serialize requests, but their optimistic onMutate callbacks still overlap.
// Hold this lock through settlement so snapshots and responses follow the same order.
export async function acquireMutationLock(key: string): Promise<() => void> {
  const previous = MUTATION_LOCKS.get(key);
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  MUTATION_LOCKS.set(key, current);
  await previous;
  return () => {
    if (MUTATION_LOCKS.get(key) === current) MUTATION_LOCKS.delete(key);
    release();
  };
}
