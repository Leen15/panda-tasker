import { TaskIndicators } from './task-indicators';
import { ParentBreadcrumb, SubtaskCount } from './subtask-tree';
import { StatusChip } from './status-chip';
import { TaskStatusToggle } from './task-status-toggle';
import { CompactSelect } from '../shared/compact-select';
import { t } from '@/lib/i18n';
import { AssigneeCombobox } from './assignee-combobox';
import { Checkbox } from '@/components/ui/checkbox';
import { memo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Decimal } from 'decimal.js';
import { Pencil } from 'lucide-react';
import { TagCombobox } from './tag-combobox';
import { TaskRowMenu } from './task-row-menu';
import { InlineEdit } from '../shared/inline-edit';
import { DateCell } from './date-cell';
import { BUILTIN_LABELS, currencySymbol, formatDate, formatDecimal } from '@/lib/format';
import type { CustomField, ListColumn, Tag, Task, TaskChanges, TaskList } from '@/lib/types';

function validateDecimal(value: string) {
  if (!value) return undefined;
  if (!/^-?\d+(\.\d{1,6})?$/.test(value)) return t('m286');
  if (new Decimal(value).abs().gte('100000000000000')) return t('m287');
}
function TitleCell({
  task,
  onSave,
  disabled,
  tags,
  projectId,
}: {
  tags: Tag[];
  projectId: string;
  task: Task;
  onSave: (changes: TaskChanges) => Promise<unknown>;
  disabled: boolean;
}) {
  const navigate = useNavigate();
  const [isEditing, setEditing] = useState(false);
  if (isEditing)
    return (
      <InlineEdit
        initiallyEditing
        onCancel={() => setEditing(false)}
        disabled={disabled}
        value={task.title}
        label={t('m288', { v0: task.title })}
        maxLength={500}
        className="w-full text-[13px]"
        onSave={async (title) => {
          await onSave({ title });
          setEditing(false);
        }}
      />
    );
  return (
    <div className="group/title flex min-w-0 items-center gap-1">
      <button
        className="min-w-12 truncate rounded px-1 py-1.5 text-left text-[13px] font-medium hover:text-primary"
        onClick={() =>
          void navigate({
            to: '.',
            search: (previous) => ({ ...previous, task: task.code || task.id }),
            resetScroll: false,
          })
        }
      >
        {task.title}
      </button>
      <TaskIndicators task={task} />
      <SubtaskCount task={task} />
      {task.code && (
        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{task.code}</span>
      )}
      <TagCombobox compact task={task} tags={tags} projectId={projectId} disabled={disabled} />
      <div className="ml-auto flex items-center">
        <TaskRowMenu task={task} disabled={disabled} />
        <button
          aria-label={t('m289', { v0: task.title })}
          title={t('m290')}
          disabled={disabled}
          className="text-muted-foreground rounded p-1 opacity-0 hover:bg-accent focus:opacity-100 group-hover/title:opacity-100"
          onClick={() => setEditing(true)}
        >
          <Pencil className="size-3" />
        </button>
      </div>
    </div>
  );
}
export const TaskCell = memo(function TaskCell({
  task,
  column,
  list,
  fields,
  tags,
  onSave,
  disabled,
  isNested = false,
}: {
  isNested?: boolean;
  task: Task;
  column: ListColumn;
  list: TaskList;
  fields: CustomField[];
  tags: Tag[];
  onSave: (changes: TaskChanges) => Promise<unknown>;
  disabled: boolean;
}) {
  if (column.builtin === 'title')
    return (
      <div className={`flex items-center gap-1 ${isNested ? 'pl-8' : ''}`}>
        <TaskStatusToggle task={task} list={list} disabled={disabled} />
        <div className="min-w-0 flex-1">
          <ParentBreadcrumb task={task} />
          <TitleCell
            task={task}
            tags={tags}
            projectId={list.projectId}
            onSave={onSave}
            disabled={disabled}
          />
        </div>
        <AssigneeCombobox
          task={task}
          projectId={list.projectId}
          onSave={onSave}
          disabled={disabled}
        />
      </div>
    );
  if (column.builtin === 'status')
    return <StatusChip task={task} list={list} disabled={disabled} onSave={onSave} />;
  if (column.builtin === 'tags')
    return <TagCombobox task={task} projectId={list.projectId} tags={tags} disabled={disabled} />;
  if (column.builtin === 'start_date' || column.builtin === 'due_date') {
    const key = column.builtin === 'start_date' ? 'startDate' : 'dueDate';
    return (
      <DateCell
        value={task[key]}
        disabled={disabled}
        label={`${BUILTIN_LABELS[column.builtin]} ${task.title}`}
        onSave={(value) => onSave({ [key]: value })}
      />
    );
  }
  if (column.builtin === 'created_at' || column.builtin === 'updated_at')
    return (
      <span className="text-muted-foreground text-xs">
        {formatDate(column.builtin === 'created_at' ? task.createdAt : task.updatedAt)}
      </span>
    );
  const field = fields.find((f) => f.id === column.fieldId);
  if (!field) return null;
  const value = task.values[field.id];
  if (field.type === 'number' || field.type === 'currency')
    return (
      <InlineEdit
        disabled={disabled}
        value={typeof value === 'string' ? value : ''}
        displayValue={
          isNested && (value == null || value === '')
            ? ''
            : formatDecimal(typeof value === 'string' ? value : null, field)
        }
        suffix={field.config.currency ? currencySymbol(field.config.currency) : undefined}
        isNumeric
        label={`${field.name} ${task.title}`}
        className="w-full text-xs tabular-nums"
        validate={validateDecimal}
        onSave={(next) => onSave({ values: { [field.id]: next || null } })}
      />
    );
  if (field.type === 'formula')
    return (
      <span className="block text-right text-xs tabular-nums">
        {isNested && (value == null || value === '')
          ? ''
          : formatDecimal(typeof value === 'string' ? value : null, field)}
      </span>
    );
  if (field.type === 'date')
    return (
      <DateCell
        value={typeof value === 'string' ? value : null}
        disabled={disabled}
        label={`${field.name} ${task.title}`}
        onSave={(next) => onSave({ values: { [field.id]: next } })}
      />
    );
  if (field.type === 'checkbox')
    return (
      <Checkbox
        aria-label={`${field.name} ${task.title}`}
        checked={value === true}
        disabled={disabled}
        onCheckedChange={(checked) =>
          void onSave({ values: { [field.id]: checked === true } }).catch(() => {})
        }
      />
    );
  if (field.type === 'select')
    return (
      <CompactSelect
        aria-label={`${field.name} ${task.title}`}
        className="compact-select w-full text-xs"
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        onChange={(event) =>
          void onSave({ values: { [field.id]: event.target.value || null } }).catch(() => {})
        }
      >
        <option value="">{t('m291')}</option>
        {field.config.options?.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </CompactSelect>
    );
  return (
    <InlineEdit
      value={typeof value === 'string' ? value : ''}
      label={`${field.name} ${task.title}`}
      disabled={disabled}
      maxLength={10000}
      className="w-full text-xs [&>svg]:hidden"
      validate={() => undefined}
      onSave={(next) => onSave({ values: { [field.id]: next || null } })}
    />
  );
});
