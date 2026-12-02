import { dragAccessibility } from '@/lib/drag-accessibility';
import { CompactSelect } from '../shared/compact-select';
import { t } from '@/lib/i18n';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Columns3, GripVertical } from 'lucide-react';
import { ViewRow } from './view-row';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { BUILTIN_LABELS, byPosition } from '@/lib/format';
import type { Aggregation, Anchor, CustomField, ListColumn, TaskList } from '@/lib/types';
export type ColumnChanges = {
  id: string;
  isVisible?: boolean;
  width?: number;
  aggregation?: Aggregation;
  anchor?: Anchor;
};
const AGGREGATIONS: Record<Aggregation, string> = {
  get none() {
    return t('m032');
  },
  get sum() {
    return t('m033');
  },
  get avg() {
    return t('m034');
  },
  get min() {
    return t('m035');
  },
  get max() {
    return t('m036');
  },
  get count() {
    return t('m037');
  },
};
function ColumnRow({
  column,
  field,
  disabled,
  change,
}: {
  column: ListColumn;
  field?: CustomField;
  disabled: boolean;
  change: (changes: ColumnChanges) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } =
    useSortable({ id: column.id, disabled });
  const label = column.builtin ? BUILTIN_LABELS[column.builtin] : field?.name;
  const isNumeric = field && ['number', 'currency', 'formula'].includes(field.type);
  return (
    <div
      ref={setNodeRef}
      data-column-id={column.id}
      className="flex items-center gap-2 rounded border bg-popover p-2"
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <button
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        disabled={disabled}
        aria-label={t('m038', { v0: label })}
        className="touch-none p-1 text-muted-foreground"
      >
        <GripVertical className="size-4" />
      </button>
      <label className="flex flex-1 items-center gap-2 text-xs">
        <Checkbox
          checked={column.isVisible}
          disabled={disabled}
          onCheckedChange={(checked) => change({ id: column.id, isVisible: checked === true })}
        />
        {label}
      </label>
      <CompactSelect
        aria-label={t('m039', { v0: label })}
        className="compact-select max-w-28 text-xs"
        disabled={disabled}
        value={column.aggregation}
        onChange={(event) =>
          change({ id: column.id, aggregation: event.target.value as Aggregation })
        }
      >
        {Object.entries(AGGREGATIONS)
          .filter(([value]) => isNumeric || value === 'none' || value === 'count')
          .map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
      </CompactSelect>
    </div>
  );
}
export function ColumnSettings({
  list,
  fields,
  disabled,
  change,
}: {
  list: TaskList;
  fields: CustomField[];
  disabled: boolean;
  change: (changes: ColumnChanges) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const columns = [...list.columns]
    .sort(byPosition)
    .filter(
      (column) =>
        column.builtin !== 'tags' &&
        (column.builtin || fields.some((field) => field.id === column.fieldId && !field.archivedAt))
    );
  return (
    <Popover>
      <PopoverTrigger asChild>
        <ViewRow
          icon={<Columns3 />}
          label={t('m040')}
          value={`${t('m132')} ${columns.filter((column) => column.isVisible).length}`}
        />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="max-h-[70vh] w-96 max-w-[calc(100vw-2rem)] overflow-auto"
      >
        <h3 className="mb-2 text-xs font-medium">{t('m041')}</h3>
        <p className="text-muted-foreground mb-3 text-xs">{t('m042')} </p>
        <DndContext
          accessibility={dragAccessibility()}
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (!over || active.id === over.id || disabled) return;
            const ordered = columns.filter((column) => column.id !== active.id);
            const from = columns.findIndex((column) => column.id === active.id);
            const to = columns.findIndex((column) => column.id === over.id);
            const index =
              ordered.findIndex((column) => column.id === over.id) + (from < to ? 1 : 0);
            change({
              id: String(active.id),
              anchor: { previousId: ordered[index - 1]?.id, nextId: ordered[index]?.id },
            });
          }}
        >
          <SortableContext
            items={columns.map((column) => column.id)}
            strategy={verticalListSortingStrategy}
          >
            <div className="space-y-2">
              {columns.map((column) => (
                <ColumnRow
                  key={column.id}
                  column={column}
                  field={fields.find((field) => field.id === column.fieldId)}
                  disabled={disabled}
                  change={change}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      </PopoverContent>
    </Popover>
  );
}
