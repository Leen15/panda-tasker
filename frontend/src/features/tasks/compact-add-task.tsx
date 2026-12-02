import { useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { t } from '@/lib/i18n';

export function CompactAddTask({
  name,
  initiallyEditing = false,
  label,
  onCancel,
  disabled,
  create,
}: {
  name: string;
  initiallyEditing?: boolean;
  label?: string;
  onCancel?: () => void;
  disabled: boolean;
  create: (title: string) => Promise<unknown>;
}) {
  const [isEditing, setEditing] = useState(initiallyEditing);
  const [title, setTitle] = useState('');
  const [hasError, setError] = useState(false);
  const isSubmitting = useRef(false);
  if (!isEditing)
    return (
      <Button
        variant="ghost"
        size="sm"
        disabled={disabled}
        className="h-8 min-h-0! justify-start px-1 text-xs font-normal text-muted-foreground"
        aria-label={label ?? t('addTaskInGroup', { name })}
        onClick={() => setEditing(true)}
      >
        <Plus className="size-3" />
        {label ?? t('addTask')}
      </Button>
    );
  return (
    <form
      className="flex h-8 items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!title.trim() || disabled || isSubmitting.current) return;
        isSubmitting.current = true;
        setError(false);
        void create(title.trim())
          .then(() => {
            setTitle('');
            setEditing(false);
          })
          .catch(() => setError(true))
          .finally(() => {
            isSubmitting.current = false;
          });
      }}
    >
      <Input
        autoFocus
        value={title}
        maxLength={500}
        disabled={disabled}
        className="h-7 min-h-0! border-transparent bg-transparent! text-xs shadow-none focus-visible:ring-1"
        aria-label={t('m112', { v0: name })}
        placeholder={t('addTask')}
        onChange={(event) => setTitle(event.target.value)}
        onBlur={() => {
          if (!title.trim()) {
            setEditing(false);
            onCancel?.();
          }
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          setTitle('');
          setError(false);
          setEditing(false);
          onCancel?.();
        }}
      />
      {hasError && (
        <span role="alert" className="text-xs text-destructive">
          {t('m326')}
        </span>
      )}
    </form>
  );
}
