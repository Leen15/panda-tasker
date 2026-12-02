import { ContainerMoveDialog } from '../workspace/container-move-dialog';
import { useTitleRename } from '../shared/title-rename';
import { ViewRow } from './view-row';
import { t } from '@/lib/i18n';
import { ColumnSettings, type ColumnChanges } from './column-settings';
import { ListFilters } from './list-filters';
import { useListQuery } from './list-query';
import { FieldManager } from './field-manager';
import { acquireMutationLock } from '@/lib/mutation-lock';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FolderInput,
  Archive,
  Braces,
  CircleDot,
  Tags,
  MoreHorizontal,
  List as ListIcon,
} from 'lucide-react';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { keys } from '@/lib/query-client';
import { byPosition } from '@/lib/format';
import type { ListColumn, TaskList } from '@/lib/types';
import { useListChange } from '../workspace/queries';
import { EntityDialog } from '../workspace/entity-dialogs';
import { EntityTitle } from '../shared/entity-title';
import { DescriptionEditor } from './description-editor';
import { StatusManager } from './status-manager';
import { TagManager } from '../tasks/tag-manager';
import { TaskTable } from '../tasks/task-table';

export function ListSection({ list }: { list: TaskList }) {
  const change = useListChange(list.projectId);
  const rename = useTitleRename();
  const isRenaming = useRef(false);
  const isAddingDescription = useRef(false);
  const [isMenuOpen, setMenuOpen] = useState(false);
  const [descriptionEditRequest, setDescriptionEditRequest] = useState(0);
  const isDescriptionEmpty = !list.description.replace(/<[^>]*>/g, '').trim();
  const client = useQueryClient();
  const [isMoving, setMoving] = useState(false);
  const [isArchiving, setArchiving] = useState(false);
  const [isManagingTags, setManagingTags] = useState(false);
  const fields = useQuery({
    queryKey: keys.fields(list.projectId),
    queryFn: ({ signal }) => api.fields(list.projectId, signal),
  });
  const tags = useQuery({
    queryKey: keys.tags(list.projectId),
    queryFn: ({ signal }) => api.tags(list.projectId, signal),
  });
  const { query, setQuery } = useListQuery(list, fields.data);
  const columnChange = useMutation({
    mutationKey: ['columns', list.id],
    mutationFn: ({ id, ...changes }: ColumnChanges) => api.updateColumn(list.id, id, changes),
    onMutate: async ({ id, ...changes }) => {
      const release = await acquireMutationLock(`list-${list.id}`);
      await client.cancelQueries({ queryKey: keys.lists(list.projectId) });
      const previous = client.getQueryData<TaskList[]>(keys.lists(list.projectId));
      client.setQueryData<TaskList[]>(keys.lists(list.projectId), (rows) =>
        rows?.map((l) =>
          l.id === list.id
            ? { ...l, columns: l.columns.map((c) => (c.id === id ? { ...c, ...changes } : c)) }
            : l
        )
      );
      return { previous, release };
    },
    onSettled: (_data, _error, _input, context) => context?.release(),
    onError: (_error, input, context) => {
      const previous = context?.previous
        ?.find((l) => l.id === list.id)
        ?.columns.find((c) => c.id === input.id);
      if (previous)
        client.setQueryData<TaskList[]>(keys.lists(list.projectId), (rows) =>
          rows?.map((l) =>
            l.id === list.id
              ? { ...l, columns: l.columns.map((c) => (c.id === input.id ? previous : c)) }
              : l
          )
        );
    },
    onSuccess: async (column: ListColumn, input) => {
      client.setQueryData<TaskList[]>(keys.lists(list.projectId), (rows) =>
        rows?.map((l) =>
          l.id === list.id
            ? {
                ...l,
                columns: l.columns.map((c) => (c.id === column.id ? column : c)).sort(byPosition),
              }
            : l
        )
      );
      if (input.aggregation !== undefined)
        await client.invalidateQueries({ queryKey: keys.tasks(list.id) });
    },
  });
  return (
    <section aria-label={t('m141', { v0: list.name })} className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center justify-start gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <ListIcon className="text-primary size-4 shrink-0" />
          <h2 className="min-w-0">
            <EntityTitle
              kind="list"
              id={list.id}
              label={t('m142')}
              value={list.name}
              className="text-xl font-semibold tracking-tight"
              onSave={(name) => change.mutateAsync({ id: list.id, name })}
            />
          </h2>
        </div>
        <Popover open={isMenuOpen} onOpenChange={setMenuOpen}>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={t('m143')}>
              <MoreHorizontal />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="w-56"
            onCloseAutoFocus={(event) => {
              if (isAddingDescription.current) {
                event.preventDefault();
                isAddingDescription.current = false;
                return;
              }
              if (!isRenaming.current) return;
              event.preventDefault();
              isRenaming.current = false;
              rename.request({ kind: 'list', id: list.id });
            }}
          >
            <div className="flex flex-col items-stretch gap-1 [&_button]:justify-start">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setMenuOpen(false);
                  isRenaming.current = true;
                }}
              >
                {t('renameList')}
              </Button>
              {isDescriptionEmpty && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    isAddingDescription.current = true;
                    setMenuOpen(false);
                    setDescriptionEditRequest((request) => request + 1);
                  }}
                >
                  {t('m044')}
                </Button>
              )}
              <StatusManager list={list} />
              <FieldManager list={list} fields={fields.data ?? []} />
              <Button variant="ghost" size="sm" onClick={() => setManagingTags(true)}>
                {t('m257')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setMenuOpen(false);
                  setMoving(true);
                }}
              >
                {t('moveList')}
              </Button>
              <Button
                aria-label={t('m144', { v0: list.name })}
                title={t('m145')}
                variant="ghost"
                size="sm"
                className="justify-start"
                onClick={() => setArchiving(true)}
              >
                <Archive />
                {t('m145')}
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      </div>
      <DescriptionEditor
        key={`${list.id}-${descriptionEditRequest}`}
        listId={list.id}
        initiallyEditing={descriptionEditRequest > 0}
        description={list.description}
        onSave={(description) => change.mutateAsync({ id: list.id, description })}
      />
      <ListFilters
        list={list}
        fields={fields.data ?? []}
        tags={tags.data ?? []}
        query={query}
        setQuery={setQuery}
        columns={
          <>
            {' '}
            <ColumnSettings
              list={list}
              fields={fields.data ?? []}
              disabled={columnChange.isPending}
              change={columnChange.mutate}
            />
          </>
        }
        actions={
          <div>
            <StatusManager
              list={list}
              trigger={<ViewRow icon={<CircleDot />} label={t('m146')} />}
            />
            <FieldManager
              list={list}
              fields={fields.data ?? []}
              trigger={<ViewRow icon={<Braces />} label={t('m078')} />}
            />
            <ViewRow icon={<Tags />} label={t('m257')} onClick={() => setManagingTags(true)} />
            <ViewRow icon={<FolderInput />} label={t('moveList')} onClick={() => setMoving(true)} />
            <ViewRow
              icon={<Archive />}
              label={t('m145')}
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setArchiving(true)}
            />
          </div>
        }
      />
      <TaskTable
        query={query}
        setQuery={setQuery}
        list={list}
        fields={fields.data}
        tags={tags.data}
        hasMetadataError={fields.isError || tags.isError}
        retryMetadata={() => {
          void fields.refetch();
          void tags.refetch();
        }}
        onResize={(id, width) => columnChange.mutate({ id, width })}
      />
      {isManagingTags && (
        <TagManager projectId={list.projectId} onClose={() => setManagingTags(false)} />
      )}
      {isMoving && (
        <ContainerMoveDialog
          entity={{ kind: 'list', list }}
          sourceProjectId={list.projectId}
          onClose={() => setMoving(false)}
        />
      )}
      {isArchiving && (
        <EntityDialog
          action={{
            kind: 'list',
            mode: 'archive',
            id: list.id,
            projectId: list.projectId,
            name: list.name,
          }}
          onClose={() => setArchiving(false)}
        />
      )}
    </section>
  );
}
