import type { ReactNode } from 'react';
import { CompactSelect } from '../shared/compact-select';
import { t } from '@/lib/i18n';
import { errorMessage } from '@/lib/error-message';
import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Braces, Pencil, Plus, Trash2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { keys } from '@/lib/query-client';
import type { CustomField, FieldInput, TaskList } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';

const TYPES: Record<CustomField['type'], string> = {
  get text() {
    return t('m053');
  },
  get number() {
    return t('m054');
  },
  get currency() {
    return t('m055');
  },
  get date() {
    return t('m056');
  },
  get checkbox() {
    return t('m057');
  },
  get select() {
    return t('m058');
  },
  get formula() {
    return t('m059');
  },
};
function FieldForm({
  field,
  fields,
  list,
  close,
}: {
  field?: CustomField;
  fields: CustomField[];
  list: TaskList;
  close: () => void;
}) {
  const [name, setName] = useState(field?.name ?? '');
  const [type, setType] = useState<CustomField['type']>(field?.type ?? 'number');
  const [precision, setPrecision] = useState(field?.config.precision ?? 2);
  const [currency, setCurrency] = useState(
    field?.config.currency ?? (field?.type === 'formula' ? '' : 'EUR')
  );
  const [options, setOptions] = useState(field?.config.options ?? []);
  const [formula, setFormula] = useState(field?.formula ?? '');
  const [isAutocomplete, setAutocomplete] = useState(false);
  const [cursor, setCursor] = useState(0);
  const formulaRef = useRef<HTMLTextAreaElement>(null);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (input: FieldInput) =>
      field
        ? api.updateField(field.id, {
            name: input.name,
            config: input.config,
            ...(type === 'formula' ? { formula: input.formula } : {}),
          })
        : api.createField(list.projectId, input, list.id),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: keys.fields(list.projectId) });
      await client.invalidateQueries({ queryKey: keys.lists(list.projectId) });
      for (const item of client.getQueryData<TaskList[]>(keys.lists(list.projectId)) ?? [])
        await client.invalidateQueries({ queryKey: keys.tasks(item.id) });
      await client.invalidateQueries({ queryKey: ['task'] });
      close();
    },
  });
  const fragment = formula.slice(0, cursor).match(/\{([a-z0-9_]*)$/i)?.[1];
  const suggestions = fields.filter(
    (candidate) =>
      candidate.id !== field?.id &&
      ['number', 'currency', 'formula'].includes(candidate.type) &&
      (fragment === undefined || candidate.key.includes(fragment))
  );
  const insert = (key: string) => {
    const before = formula.slice(0, cursor);
    const start = fragment === undefined ? cursor : before.lastIndexOf('{');
    const next = `${formula.slice(0, start)}{${key}}${formula.slice(cursor)}`;
    setFormula(next);
    setAutocomplete(false);
    requestAnimationFrame(() => {
      formulaRef.current?.focus();
      formulaRef.current?.setSelectionRange(start + key.length + 2, start + key.length + 2);
    });
  };
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({
          name: name.trim(),
          type,
          config:
            type === 'select'
              ? { options }
              : ['number', 'currency', 'formula'].includes(type)
                ? {
                    precision,
                    ...(type === 'currency' || (type === 'formula' && currency)
                      ? { currency }
                      : {}),
                  }
                : {},
          formula: type === 'formula' ? formula : null,
        });
      }}
    >
      <label className="grid gap-1 text-sm">
        {t('m060')}{' '}
        <Input
          aria-label={t('m060')}
          required
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      {field && (
        <p className="text-muted-foreground text-xs">
          {t('m061')} <code>{`{${field.key}}`}</code> {t('m062')}{' '}
        </p>
      )}
      <label className="grid gap-1 text-sm">
        {t('m063')}{' '}
        <CompactSelect
          aria-label={t('m063')}
          className="compact-select"
          disabled={!!field}
          value={type}
          onChange={(event) => {
            setType(event.target.value as CustomField['type']);
            setCurrency(event.target.value === 'formula' ? '' : 'EUR');
          }}
        >
          {Object.entries(TYPES).map(([type, name]) => (
            <option key={type} value={type}>
              {name}
            </option>
          ))}
        </CompactSelect>
      </label>
      {['number', 'currency', 'formula'].includes(type) && (
        <label className="grid gap-1 text-sm">
          {t('m064')}{' '}
          <Input
            aria-label={t('m064')}
            type="number"
            min={0}
            max={6}
            value={precision}
            onChange={(event) => setPrecision(Number(event.target.value))}
          />
        </label>
      )}
      {(type === 'currency' || type === 'formula') && (
        <label className="grid gap-1 text-sm">
          {t('m065')}{' '}
          <Input
            aria-label={t('m066')}
            maxLength={3}
            pattern="[A-Za-z]{3}"
            required={type === 'currency'}
            value={currency}
            onChange={(event) => setCurrency(event.target.value.toUpperCase())}
          />
        </label>
      )}
      {type === 'select' && (
        <div className="grid gap-2">
          <p className="text-xs">{t('m067')}</p>
          {options.map((option, index) => (
            <div key={option.id} className="flex gap-2">
              <Input
                aria-label={t('m068', { v0: index + 1 })}
                value={option.name}
                required
                maxLength={100}
                onChange={(event) =>
                  setOptions(
                    options.map((item, i) =>
                      i === index ? { ...item, name: event.target.value } : item
                    )
                  )
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t('m069', { v0: index + 1 })}
                onClick={() => setOptions(options.filter((_, i) => i !== index))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              setOptions([...options, { id: crypto.randomUUID(), name: '', color: 'slate' }])
            }
          >
            {t('m070')}{' '}
          </Button>
        </div>
      )}
      {type === 'formula' && (
        <div className="grid gap-2">
          <label className="grid gap-1 text-sm">
            {t('m059')}{' '}
            <Textarea
              ref={formulaRef}
              aria-label={t('m059')}
              required
              maxLength={1000}
              className="font-mono"
              value={formula}
              onChange={(event) => {
                setFormula(event.target.value);
                setCursor(event.target.selectionStart);
                setAutocomplete(true);
              }}
              onSelect={(event) => setCursor(event.currentTarget.selectionStart)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && isAutocomplete) {
                  event.stopPropagation();
                  setAutocomplete(false);
                }
              }}
            />
          </label>
          <p className="text-muted-foreground text-xs">
            {t('m071')} {'{'} {t('m072')}{' '}
          </p>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setCursor(formulaRef.current?.selectionStart ?? formula.length);
              setAutocomplete(!isAutocomplete);
            }}
          >
            {t('m073')}{' '}
          </Button>
          {isAutocomplete && (
            <div
              role="listbox"
              aria-label={t('m074')}
              className="max-h-36 overflow-auto rounded border"
            >
              {suggestions.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="block w-full px-3 py-2 text-left text-xs hover:bg-accent"
                  onClick={() => insert(candidate.key)}
                >
                  {candidate.name} {t('m075')} {`{${candidate.key}}`}
                </button>
              ))}
              {!suggestions.length && <p className="p-2 text-xs">{t('m076')}</p>}
            </div>
          )}
        </div>
      )}
      {save.isError && (
        <p role="alert" className="text-destructive text-sm">
          {save.error instanceof ApiError ? `${save.error.errorCode}: ` : ''}
          {errorMessage(save.error)}
        </p>
      )}
      <Button disabled={save.isPending || !name.trim()}>
        {save.isPending ? t('m050') : t('m077')}
      </Button>
    </form>
  );
}
export function FieldManager({
  list,
  fields,
  trigger,
}: {
  list: TaskList;
  fields: CustomField[];
  trigger?: ReactNode;
}) {
  const [isOpen, setOpen] = useState(false);
  const [editing, setEditing] = useState<CustomField | 'new' | null>(null);
  const [deleting, setDeleting] = useState<CustomField | null>(null);
  const client = useQueryClient();
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteField(id),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: keys.fields(list.projectId) });
      await client.invalidateQueries({ queryKey: keys.lists(list.projectId) });
      await client.invalidateQueries({ queryKey: ['tasks'] });
      await client.invalidateQueries({ queryKey: ['task'] });
      setDeleting(null);
    },
  });
  return (
    <>
      <Dialog
        open={isOpen}
        onOpenChange={(open) => {
          if (!remove.isPending) {
            setOpen(open);
            setEditing(null);
            setDeleting(null);
          }
        }}
      >
        <DialogTrigger asChild>
          {trigger ?? (
            <Button variant="ghost" size="sm">
              <Braces />
              {t('m078')}
            </Button>
          )}
        </DialogTrigger>
        <DialogContent className="max-h-[85vh] overflow-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? (editing === 'new' ? t('m079') : t('m080')) : t('m081')}
            </DialogTitle>
            <DialogDescription>{t('m082')} </DialogDescription>
          </DialogHeader>
          {editing ? (
            <FieldForm
              key={editing === 'new' ? 'new' : editing.id}
              field={editing === 'new' ? undefined : editing}
              fields={fields}
              list={list}
              close={() => setEditing(null)}
            />
          ) : deleting ? (
            <div className="grid gap-3">
              <p>
                {t('m083')} {deleting.name} {t('m084')}
              </p>
              {remove.isError && (
                <p role="alert" className="text-destructive text-sm">
                  {remove.error instanceof ApiError ? `${remove.error.errorCode}: ` : ''}
                  {errorMessage(remove.error)}
                </p>
              )}
              <Button
                variant="destructive"
                disabled={remove.isPending}
                onClick={() => remove.mutate(deleting.id)}
              >
                {t('m085')}{' '}
              </Button>
              <Button variant="ghost" onClick={() => setDeleting(null)}>
                {t('m086')}{' '}
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              {fields
                .filter((field) => !field.archivedAt)
                .map((field) => (
                  <div key={field.id} className="flex items-center gap-2 rounded border p-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm">{field.name}</p>
                      <p className="text-muted-foreground text-xs">
                        {TYPES[field.type]} {t('m075')} {field.key}
                      </p>
                    </div>
                    <Button
                      aria-label={t('m087', { v0: field.name })}
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => setEditing(field)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      aria-label={t('m088', { v0: field.name })}
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => {
                        setDeleting(field);
                        remove.reset();
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ))}
              <Button size="sm" onClick={() => setEditing('new')}>
                <Plus />
                {t('m079')}{' '}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
