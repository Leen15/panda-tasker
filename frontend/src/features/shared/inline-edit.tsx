import { t } from '@/lib/i18n';
import { useLayoutEffect, useRef, useState } from 'react';
import { Pencil, Loader2, AlertCircle } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

export function InlineEdit({
  value,
  label,
  onSave,
  className,
  maxLength = 160,
  validate,
  initiallyEditing = false,
  disabled = false,
  onCancel,
  displayValue,
  suffix,
  isNumeric = false,
  multiline = false,
}: {
  value: string;
  label: string;
  onSave: (value: string) => Promise<unknown>;
  className?: string;
  maxLength?: number;
  validate?: (value: string) => string | undefined;
  initiallyEditing?: boolean;
  disabled?: boolean;
  onCancel?: () => void;
  displayValue?: string;
  suffix?: string;
  isNumeric?: boolean;
  multiline?: boolean;
}) {
  const [isEditing, setEditing] = useState(initiallyEditing);
  const [draft, setDraft] = useState(value);
  const [isSaving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const isSubmitting = useRef(false);
  const isCancelled = useRef(false);
  useLayoutEffect(() => {
    const element = textarea.current;
    if (!isEditing || !multiline || !element) return;
    element.style.height = '0px';
    element.style.height = `${element.scrollHeight}px`;
  }, [draft, isEditing, multiline]);
  const save = async () => {
    if (isSubmitting.current || isCancelled.current) return;
    const next = (multiline ? draft.replace(/\r\n?|\n/g, ' ') : draft).trim();
    const invalid = validate ? validate(next) : !next ? t('m173') : undefined;
    if (invalid) {
      setError(invalid);
      return;
    }
    if (next === value) {
      setEditing(false);
      onCancel?.();
      return;
    }
    isSubmitting.current = true;
    setSaving(true);
    setError('');
    try {
      await onSave(next);
      setEditing(false);
    } catch {
      setError(t('m174'));
    } finally {
      isSubmitting.current = false;
      setSaving(false);
    }
  };
  if (isEditing)
    return (
      <div
        className={cn('relative min-w-0 flex-1 text-sm', className)}
        onClick={(e) => e.stopPropagation()}
      >
        {multiline ? (
          <Textarea
            ref={textarea}
            style={{
              fontSize: 'inherit',
              fontWeight: 'inherit',
              lineHeight: 'inherit',
              letterSpacing: 'inherit',
            }}
            autoFocus
            data-inline-edit
            aria-label={label}
            aria-invalid={!!error}
            value={draft}
            maxLength={maxLength}
            disabled={isSaving || disabled}
            className={cn(
              'block min-h-0 w-full resize-none overflow-x-hidden overflow-y-hidden rounded border border-transparent bg-transparent! px-1 py-1 text-sm whitespace-pre-wrap break-words shadow-none focus-visible:ring-1',
              className
            )}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void save()}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                void save();
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                isCancelled.current = true;
                setEditing(false);
                setError('');
                onCancel?.();
              }
            }}
          />
        ) : (
          <Input
            ref={input}
            style={{
              fontSize: 'inherit',
              fontWeight: 'inherit',
              lineHeight: 'inherit',
              letterSpacing: 'inherit',
            }}
            autoFocus
            data-inline-edit
            aria-label={label}
            aria-invalid={!!error}
            value={draft}
            maxLength={maxLength}
            disabled={isSaving || disabled}
            className={cn(
              'h-8 w-full rounded border border-transparent bg-transparent! px-1 py-1 text-sm shadow-none focus-visible:ring-1',
              isNumeric && 'text-right tabular-nums',
              className
            )}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void save()}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                void save();
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                isCancelled.current = true;
                setEditing(false);
                setError('');
                onCancel?.();
              }
            }}
          />
        )}
        {suffix && (
          <span
            aria-hidden
            ref={(element) => {
              if (element && input.current)
                input.current.style.paddingRight = `${element.getBoundingClientRect().width + 4}px`;
            }}
            className="pointer-events-none absolute top-0 right-[5px] flex h-8 items-center text-xs"
          >
            {`\u00a0${suffix}`}
          </span>
        )}
        {error && (
          <span role="alert" className="text-destructive text-xs">
            {error}
          </span>
        )}
      </div>
    );
  return (
    <button
      type="button"
      aria-label={label}
      disabled={isSaving || disabled}
      className={cn(
        'group/edit relative flex h-8 min-w-0 items-center rounded border border-transparent px-1 py-1 text-left hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring',
        multiline && 'h-auto min-h-8 items-start',
        isNumeric && 'w-full justify-end text-right tabular-nums',
        className
      )}
      onClick={(e) => {
        e.stopPropagation();
        isCancelled.current = false;
        setDraft(value);
        setEditing(true);
      }}
    >
      <span className={multiline ? 'min-w-0 wrap-anywhere' : 'truncate'}>
        {displayValue ?? (value || '—')}
      </span>
      {isSaving ? (
        <Loader2 className="absolute right-1 size-3 animate-spin" />
      ) : error ? (
        <AlertCircle className="text-destructive absolute right-1 size-3" />
      ) : (
        <Pencil
          className={cn(
            'text-muted-foreground absolute right-1 size-3 opacity-0 group-hover/edit:opacity-100 group-focus-visible/edit:opacity-100',
            isNumeric && 'hidden'
          )}
        />
      )}
    </button>
  );
}
