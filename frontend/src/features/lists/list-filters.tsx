import { UserAvatar } from '../users/user-avatar';
import { ViewRow } from './view-row';
import { Separator } from '@/components/ui/separator';
import { BUILTIN_LABELS } from '@/lib/format';
import { useMutationState } from '@tanstack/react-query';
import { TaskCreateDialog } from '../tasks/task-create-dialog';
import { CompactSelect } from '../shared/compact-select';
import { t } from '@/lib/i18n';
import { useEffect, useState, type ReactNode } from 'react';
import {
  Filter,
  Search,
  X,
  Settings,
  Users,
  CircleCheck,
  Plus,
  ChevronDown,
  Layers,
  ArrowDownUp,
  ArrowLeft,
  Check,
  LoaderCircle,
  AlertCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { useIsMobile } from '@/hooks/use-mobile';
import { useMembers, useContext } from '../users/queries';
import { tagStyle } from '@/lib/format';
import type { CustomField, FieldFilter, Tag, TaskList, TaskQuery } from '@/lib/types';
import { useListChange } from '../workspace/queries';

const OPERATORS: Record<FieldFilter['op'], string> = {
  eq: '=',
  neq: '≠',
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
  get contains() {
    return t('m089');
  },
  get is_empty() {
    return t('m090');
  },
  get is_not_empty() {
    return t('m091');
  },
};
function ConditionEditor({
  fields,
  add,
}: {
  fields: CustomField[];
  add: (filter: FieldFilter) => void;
}) {
  const [fieldId, setFieldId] = useState('');
  const [op, setOp] = useState<FieldFilter['op']>('eq');
  const [value, setValue] = useState('');
  const field = fields.find((field) => field.id === fieldId);
  const isNumeric = field && ['number', 'currency', 'formula'].includes(field.type);
  const operators: FieldFilter['op'][] =
    isNumeric || field?.type === 'date'
      ? ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'is_empty', 'is_not_empty']
      : field?.type === 'text'
        ? ['eq', 'neq', 'contains', 'is_empty', 'is_not_empty']
        : ['eq', 'neq', 'is_empty', 'is_not_empty'];
  const needsValue = op !== 'is_empty' && op !== 'is_not_empty';
  return (
    <div className="grid gap-2 border-t pt-3">
      <p className="text-xs font-medium">{t('m092')}</p>
      <CompactSelect
        aria-label={t('m093')}
        className="compact-select"
        value={fieldId}
        onChange={(event) => {
          setFieldId(event.target.value);
          setOp('eq');
          setValue('');
        }}
      >
        <option value="">{t('m094')}</option>
        {fields.map((field) => (
          <option key={field.id} value={field.id}>
            {field.name}
          </option>
        ))}
      </CompactSelect>
      <CompactSelect
        aria-label={t('m095')}
        className="compact-select"
        value={op}
        onChange={(event) => setOp(event.target.value as FieldFilter['op'])}
      >
        {operators.map((op) => (
          <option key={op} value={op}>
            {OPERATORS[op]}
          </option>
        ))}
      </CompactSelect>
      {needsValue &&
        (field?.type === 'checkbox' ? (
          <CompactSelect
            aria-label={t('m096')}
            className="compact-select"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          >
            <option value="">{t('m097')}</option>
            <option value="true">{t('m098')}</option>
            <option value="false">{t('m099')}</option>
          </CompactSelect>
        ) : field?.type === 'select' ? (
          <CompactSelect
            aria-label={t('m096')}
            className="compact-select"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          >
            <option value="">{t('m097')}</option>
            {field.config.options?.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </CompactSelect>
        ) : (
          <Input
            aria-label={t('m096')}
            type={field?.type === 'date' ? 'date' : 'text'}
            inputMode={isNumeric ? 'decimal' : undefined}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        ))}
      <Button
        size="sm"
        variant="outline"
        disabled={
          !field || (needsValue && (!value || (isNumeric && !/^-?\d+(\.\d+)?$/.test(value))))
        }
        onClick={() => {
          add({
            fieldId,
            op,
            ...(needsValue ? { value: field?.type === 'checkbox' ? value === 'true' : value } : {}),
          });
          setValue('');
        }}
      >
        {t('m100')}{' '}
      </Button>
    </div>
  );
}
export function ListFilters({
  list,
  fields,
  tags,
  query,
  setQuery,
  columns,
  actions,
}: {
  columns: ReactNode;
  actions: ReactNode;
  list: TaskList;
  fields: CustomField[];
  tags: Tag[];
  query: TaskQuery;
  setQuery: (query: TaskQuery) => void;
}) {
  const save = useListChange(list.projectId);
  const members = useMembers(list.projectId);
  const context = useContext();
  const mobile = useIsMobile();
  const [panel, setPanel] = useState<'filters' | 'assignees' | 'view' | 'group' | 'sort' | null>(
    null
  );
  const mutations = useMutationState({
    filters: {
      predicate: (mutation) => {
        const key = mutation.options.mutationKey;
        const variables = mutation.state.variables as { id?: string } | undefined;
        return (
          (key?.[1] === list.id && ['task-change', 'columns'].includes(String(key[0]))) ||
          (key?.[0] === 'list-change' && variables?.id === list.id)
        );
      },
    },
    select: (mutation) => ({
      key: String(mutation.options.mutationKey),
      status: mutation.state.status,
    }),
  });
  const latest = Object.values(
    Object.fromEntries(mutations.map((mutation) => [mutation.key, mutation.status]))
  );
  const isSaving = mutations.some((mutation) => mutation.status === 'pending');
  const hasError = latest.includes('error');
  const [searchOpen, setSearchOpen] = useState(!!query.search);
  const [draftSearch, setDraftSearch] = useState({ value: query.search ?? '', base: query.search });
  const search = draftSearch.base === query.search ? draftSearch.value : (query.search ?? '');
  const setSearch = (value: string) => setDraftSearch({ value, base: query.search });
  const [memberSearch, setMemberSearch] = useState('');
  const [creatingStatusId, setCreatingStatusId] = useState<string | null>(null);
  useEffect(() => {
    if (search === (query.search ?? '')) return;
    const timer = setTimeout(() => setQuery({ ...query, search: search || undefined }), 250);
    return () => clearTimeout(timer);
  }, [search, query, setQuery]);
  const count =
    (query.statusIds?.length ?? 0) +
    (query.tagIds?.length ?? 0) +
    (query.assigneeIds?.length ?? 0) +
    (query.fieldFilters?.length ?? 0) +
    Number(!!query.statusCategory) +
    Number(!!query.dueFrom) +
    Number(!!query.dueTo) +
    Number(query.hasDueDate !== undefined);
  const icon = (label: string, node: ReactNode, click: () => void, active = false) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          onClick={click}
          className={`${active ? 'bg-primary/15 text-primary' : 'text-muted-foreground'} ${[t('m104'), t('m106')].includes(label) ? 'hidden sm:inline-flex' : ''}`}
        >
          {node}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
  const patch = (changes: Partial<TaskQuery>) => setQuery({ ...query, ...changes });
  const toggle = (ids: string[], id: string, checked: boolean) =>
    checked ? [...ids, id] : ids.filter((value) => value !== id);
  return (
    <div className="my-2 flex min-h-9 items-center gap-1" role="toolbar" aria-label={t('m101')}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('groupBy')}
            className={`mr-auto h-8 gap-1 px-1 text-xs font-normal text-muted-foreground ${searchOpen ? 'hidden sm:flex' : 'flex'}`}
          >
            <Layers className="size-3" />
            {query.groupByStatus === false ? t('groupNone') : t('m015')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {[true, false].map((grouped) => (
            <DropdownMenuItem
              key={String(grouped)}
              disabled={save.isPending}
              onSelect={() => {
                patch({ groupByStatus: grouped });
                save.mutate({
                  id: list.id,
                  viewConfig: { ...list.viewConfig, groupByStatus: grouped },
                });
              }}
            >
              {grouped ? t('m015') : t('groupNone')}
              {(query.groupByStatus !== false) === grouped && <Check className="ml-auto size-3" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {(isSaving || hasError) && (
        <span
          role="status"
          title={isSaving ? t('m050') : t('m194')}
          className="text-muted-foreground"
        >
          {isSaving ? (
            <LoaderCircle className="size-3.5 animate-spin" />
          ) : (
            <AlertCircle className="size-3.5 text-destructive" />
          )}
          <span className="sr-only">{isSaving ? t('m050') : t('m194')}</span>
        </span>
      )}
      {icon(
        t('m102'),
        <>
          <Filter />
          {count > 0 && <span className="text-[10px]">{count}</span>}
        </>,
        () => setPanel('filters'),
        count > 0
      )}
      {count > 0 &&
        icon(t('m103'), <X />, () =>
          setQuery({ search: query.search, sort: query.sort, groupByStatus: query.groupByStatus })
        )}
      {icon(
        t('m104'),
        <CircleCheck />,
        () => patch({ statusCategory: query.statusCategory === 'active' ? undefined : 'active' }),
        query.statusCategory !== 'active'
      )}
      {icon(t('m105'), <Users />, () => setPanel('assignees'), !!query.assigneeIds?.length)}
      {context.data &&
        icon(
          t('m106'),
          <UserAvatar userId={context.data.userId} name={context.data.name} className="size-5" />,
          () =>
            patch({
              assigneeIds: query.assigneeIds?.includes(context.data!.userId)
                ? undefined
                : [context.data!.userId],
            }),
          query.assigneeIds?.includes(context.data.userId)
        )}
      {searchOpen ? (
        <label className="relative min-w-0">
          <Search className="absolute left-2 top-2.5 size-3.5 text-muted-foreground" />
          <Input
            autoFocus
            className="h-9 w-32 pl-7 text-xs sm:w-48"
            aria-label={t('m108', { v0: list.name })}
            placeholder={t('listTaskSearchPlaceholder')}
            maxLength={200}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onBlur={() => {
              if (!search.trim()) {
                setSearch('');
                setSearchOpen(false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !search) setSearchOpen(false);
            }}
          />
        </label>
      ) : (
        icon(t('m110'), <Search />, () => setSearchOpen(true))
      )}
      <span className={searchOpen ? 'hidden' : 'sm:hidden'}>
        {icon(t('m135'), <ArrowDownUp />, () => setPanel('view'))}
      </span>
      {icon(t('m111'), <Settings />, () => setPanel('view'))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" className="h-8 gap-1">
            <Plus />
            <span className="hidden sm:inline">{t('m014')}</span>
            <ChevronDown className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {list.statuses.map((status) => (
            <DropdownMenuItem
              key={status.id}
              onSelect={() => {
                setPanel(null);
                setCreatingStatusId(status.id);
              }}
            >
              <span
                className="size-2 rounded-full"
                style={{ background: tagStyle(status.color).background }}
              />
              {status.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Sheet
        open={panel !== null}
        onOpenChange={(open) => {
          if (!open) setPanel(null);
        }}
      >
        <SheetContent
          side={mobile ? 'bottom' : 'right'}
          className="max-h-[90dvh] gap-0 p-0 sm:max-h-dvh sm:w-[360px]"
          aria-describedby={undefined}
        >
          <SheetHeader className="shrink-0 border-b px-5 py-5 pr-12">
            <SheetTitle>
              {panel === 'filters'
                ? t('m102')
                : panel === 'assignees'
                  ? t('m105')
                  : panel === 'group'
                    ? t('groupBy')
                    : panel === 'sort'
                      ? t('sort')
                      : t('m111')}
            </SheetTitle>
            <SheetDescription>{list.name}</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {panel === 'assignees' && (
              <div className="space-y-3">
                <Input
                  placeholder={t('m113')}
                  aria-label={t('m114')}
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                />
                {members.data
                  ?.filter((member) =>
                    member.name.toLowerCase().includes(memberSearch.toLowerCase())
                  )
                  .map((member) => (
                    <label
                      key={member.id}
                      data-member-id={member.id}
                      className="flex min-h-9 items-center gap-2 text-sm"
                    >
                      <UserAvatar userId={member.id} name={member.name} className="text-xs" />
                      {member.name}
                      <Checkbox
                        className="ml-auto"
                        checked={query.assigneeIds?.includes(member.id) ?? false}
                        onCheckedChange={(checked) =>
                          patch({
                            assigneeIds: toggle(
                              query.assigneeIds ?? [],
                              member.id,
                              checked === true
                            ),
                          })
                        }
                      />
                    </label>
                  ))}
                <Button size="sm" variant="ghost" onClick={() => patch({ assigneeIds: undefined })}>
                  {t('m115')}
                </Button>
              </div>
            )}
            {panel === 'filters' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <h3 className="text-xs font-medium">{t('m105')}</h3>
                  {members.data?.map((member) => (
                    <label key={member.id} className="flex items-center gap-2 text-xs">
                      <Checkbox
                        checked={query.assigneeIds?.includes(member.id) ?? false}
                        onCheckedChange={(checked) =>
                          patch({
                            assigneeIds: toggle(
                              query.assigneeIds ?? [],
                              member.id,
                              checked === true
                            ),
                          })
                        }
                      />
                      <UserAvatar userId={member.id} name={member.name} />
                      {member.name}
                    </label>
                  ))}
                </div>
                <div className="space-y-2">
                  <h3 className="text-xs font-medium">{t('m116')}</h3>
                  {list.statuses.map((status) => (
                    <label key={status.id} className="flex items-center gap-2 text-xs">
                      <Checkbox
                        checked={query.statusIds?.includes(status.id) ?? false}
                        onCheckedChange={(checked) =>
                          patch({
                            statusIds: toggle(query.statusIds ?? [], status.id, checked === true),
                          })
                        }
                      />
                      {status.name}
                    </label>
                  ))}
                  <CompactSelect
                    aria-label={t('m117')}
                    className="compact-select w-full"
                    value={query.statusCategory ?? ''}
                    onChange={(event) =>
                      patch({
                        statusCategory: (event.target.value ||
                          undefined) as TaskQuery['statusCategory'],
                      })
                    }
                  >
                    <option value="">{t('m118')}</option>
                    <option value="active">{t('m119')}</option>
                    <option value="completed">{t('m120')}</option>
                  </CompactSelect>
                </div>
                <div className="space-y-2">
                  <h3 className="text-xs font-medium">{t('m016')}</h3>
                  {tags.map((tag) => (
                    <label key={tag.id} className="flex items-center gap-2 text-xs">
                      <Checkbox
                        checked={query.tagIds?.includes(tag.id) ?? false}
                        onCheckedChange={(checked) =>
                          patch({ tagIds: toggle(query.tagIds ?? [], tag.id, checked === true) })
                        }
                      />
                      <span className="tag-pill" style={tagStyle(tag.color)}>
                        {tag.name}
                      </span>
                    </label>
                  ))}
                  <CompactSelect
                    aria-label={t('m121')}
                    className="compact-select w-full"
                    value={query.tagMode ?? 'any'}
                    onChange={(event) =>
                      patch({ tagMode: event.target.value as TaskQuery['tagMode'] })
                    }
                  >
                    <option value="any">{t('m122')}</option>
                    <option value="all">{t('m123')}</option>
                    <option value="none">{t('m124')}</option>
                  </CompactSelect>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label>
                    {t('m125')}{' '}
                    <Input
                      aria-label={t('m125')}
                      type="date"
                      value={query.dueFrom ?? ''}
                      onChange={(event) => patch({ dueFrom: event.target.value || undefined })}
                    />
                  </label>
                  <label>
                    {t('m126')}{' '}
                    <Input
                      aria-label={t('m126')}
                      type="date"
                      value={query.dueTo ?? ''}
                      onChange={(event) => patch({ dueTo: event.target.value || undefined })}
                    />
                  </label>
                </div>
                <CompactSelect
                  aria-label={t('m127')}
                  className="compact-select w-full"
                  value={query.hasDueDate === undefined ? '' : String(query.hasDueDate)}
                  onChange={(event) =>
                    patch({
                      hasDueDate:
                        event.target.value === '' ? undefined : event.target.value === 'true',
                    })
                  }
                >
                  <option value="">{t('m128')}</option>
                  <option value="true">{t('m129')}</option>
                  <option value="false">{t('m130')}</option>
                </CompactSelect>
                {query.fieldFilters?.map((filter, index) => (
                  <div key={index} className="flex items-center justify-between gap-2 text-xs">
                    <span>
                      {fields.find((field) => field.id === filter.fieldId)?.name}{' '}
                      {OPERATORS[filter.op]} {String(filter.value ?? '')}
                    </span>
                    <Button
                      aria-label={t('m131', { v0: index + 1 })}
                      size="icon-sm"
                      variant="ghost"
                      onClick={() =>
                        patch({ fieldFilters: query.fieldFilters?.filter((_, i) => i !== index) })
                      }
                    >
                      <X />
                    </Button>
                  </div>
                ))}
                <ConditionEditor
                  fields={fields.filter((field) => !field.archivedAt)}
                  add={(filter) => patch({ fieldFilters: [...(query.fieldFilters ?? []), filter] })}
                />
              </div>
            )}
            {(panel === 'group' || panel === 'sort') && (
              <div>
                <Button variant="ghost" size="sm" onClick={() => setPanel('view')}>
                  <ArrowLeft />
                  {t('m111')}
                </Button>
                <Separator className="my-3" />
                {panel === 'group' ? (
                  [true, false].map((grouped) => (
                    <Button
                      key={String(grouped)}
                      variant="ghost"
                      className="h-11 w-full justify-start"
                      role="radio"
                      aria-checked={(query.groupByStatus !== false) === grouped}
                      onClick={() => {
                        patch({ groupByStatus: grouped });
                        setPanel('view');
                      }}
                    >
                      <Layers />
                      {grouped ? t('m015') : t('groupNone')}
                      {(query.groupByStatus !== false) === grouped && <Check className="ml-auto" />}
                    </Button>
                  ))
                ) : (
                  <>
                    <Button
                      variant="ghost"
                      className="h-11 w-full justify-start"
                      onClick={() => patch({ sort: [] })}
                    >
                      <ArrowDownUp />
                      {t('manualOrder')}
                      {!query.sort?.length && <Check className="ml-auto" />}
                    </Button>
                    {[
                      ...Object.entries(BUILTIN_LABELS),
                      ...fields
                        .filter((field) => !field.archivedAt)
                        .map((field) => [field.id, field.name]),
                    ].map(([column, label]) => (
                      <DropdownMenu key={column}>
                        <DropdownMenuTrigger asChild>
                          <ViewRow
                            icon={<ArrowDownUp />}
                            label={label}
                            value={
                              query.sort?.[0]?.column === column
                                ? query.sort[0].direction === 'asc'
                                  ? t('ascending')
                                  : t('descending')
                                : undefined
                            }
                          />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {(['asc', 'desc'] as const).map((direction) => (
                            <DropdownMenuItem
                              key={direction}
                              onSelect={() => patch({ sort: [{ column, direction }] })}
                            >
                              {direction === 'asc' ? t('ascending') : t('descending')}
                              {query.sort?.[0]?.column === column &&
                                query.sort[0].direction === direction && <Check />}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ))}
                  </>
                )}
              </div>
            )}
            {panel === 'view' && (
              <div>
                <h3 className="px-3 pb-2 pt-1 text-xs font-medium text-muted-foreground">
                  {t('viewSection')}
                </h3>
                <ViewRow
                  icon={<Layers />}
                  label={t('groupBy')}
                  value={query.groupByStatus === false ? t('groupNone') : t('m015')}
                  onClick={() => setPanel('group')}
                />
                <ViewRow
                  icon={<ArrowDownUp />}
                  label={t('sort')}
                  value={
                    query.sort?.length
                      ? `${BUILTIN_LABELS[query.sort[0].column as keyof typeof BUILTIN_LABELS] ?? fields.find((field) => field.id === query.sort?.[0]?.column)?.name ?? ''} ${query.sort[0].direction === 'asc' ? '↑' : '↓'}`
                      : t('manualOrder')
                  }
                  onClick={() => setPanel('sort')}
                />
                {columns}
                <ViewRow
                  icon={<Filter />}
                  label={t('m102')}
                  value={count || t('m133')}
                  onClick={() => setPanel('filters')}
                />
                <Separator className="my-3" />
                <h3 className="px-3 pb-2 text-xs font-medium text-muted-foreground">
                  {t('listSection')}
                </h3>
                {actions}
                {query.sort?.length ? (
                  <p className="px-3 pt-3 text-xs text-muted-foreground">{t('m140')}</p>
                ) : null}
              </div>
            )}
          </div>
          {panel === 'view' && (
            <footer className="mt-auto flex shrink-0 gap-2 border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <Button variant="secondary" className="flex-1" onClick={() => setQuery({})}>
                {t('m138')}
              </Button>
              <Button
                className="flex-1"
                disabled={save.isPending}
                onClick={() => {
                  const { sort, groupByStatus, ...filters } = query;
                  save.mutate({
                    id: list.id,
                    viewConfig: {
                      ...list.viewConfig,
                      groupByStatus: groupByStatus !== false,
                      sort: sort ?? [],
                      filters,
                    },
                  });
                }}
              >
                {save.isPending ? t('m050') : t('m139')}
              </Button>
            </footer>
          )}
        </SheetContent>
      </Sheet>
      {creatingStatusId && (
        <TaskCreateDialog
          list={list}
          statusId={creatingStatusId}
          onClose={() => setCreatingStatusId(null)}
        />
      )}
    </div>
  );
}
