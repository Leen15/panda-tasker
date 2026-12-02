import { t } from '@/lib/i18n';
import { createContext, useContext } from 'react';
import type { Task } from '@/lib/types';
type Selection = {
  selected: Record<string, Task>;
  toggle: (tasks: Task[], isSelected: boolean) => void;
  reconcile: (listId: string, tasks: Task[]) => void;
  isPending: boolean;
};
export const SelectionContext = createContext<Selection | null>(null);
export function useSelection() {
  const value = useContext(SelectionContext);
  if (!value) throw new Error(t('m324'));
  return value;
}
