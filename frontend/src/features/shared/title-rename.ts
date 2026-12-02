import { createContext, useContext } from 'react';

export type Target = { kind: 'project' | 'list'; id: string };
export const RenameContext = createContext<{
  target: Target | null;
  request: (target: Target | null) => void;
}>({ target: null, request: () => {} });

export const useTitleRename = () => useContext(RenameContext);
