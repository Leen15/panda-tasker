import { useState, type ReactNode } from 'react';
import { InlineEdit } from './inline-edit';
import { RenameContext, useTitleRename, type Target } from './title-rename';

export function TitleRenameProvider({ children }: { children: ReactNode }) {
  const [target, request] = useState<Target | null>(null);
  return <RenameContext.Provider value={{ target, request }}>{children}</RenameContext.Provider>;
}

export function EntityTitle({
  kind,
  id,
  value,
  label,
  className,
  onSave,
}: Target & {
  value: string;
  label: string;
  className?: string;
  onSave: (value: string) => Promise<unknown>;
}) {
  const { target, request } = useTitleRename();
  if (target?.kind !== kind || target.id !== id)
    return <span className={`block truncate px-1 py-1 ${className ?? ''}`}>{value}</span>;
  return (
    <InlineEdit
      initiallyEditing
      value={value}
      label={label}
      className={className}
      onCancel={() => request(null)}
      onSave={async (name) => {
        await onSave(name);
        request(null);
      }}
    />
  );
}
