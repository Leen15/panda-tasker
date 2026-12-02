// Normalize cleanup callbacks at the boundary between React 19 ref declarations.
// Both object refs and callback refs retain their cleanup behavior.
export function composeRef<T>(
  ref: ((node: T | null) => unknown) | { current: T | null } | null | undefined
) {
  return (node: T | null) => {
    if (typeof ref === 'function') {
      const cleanup = ref(node);
      if (typeof cleanup === 'function')
        return () => {
          cleanup();
        };
      return;
    }
    if (ref) ref.current = node;
  };
}
