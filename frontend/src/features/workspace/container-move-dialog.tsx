import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { CompactSelect } from '../shared/compact-select';
import { projectRouteReference, useLists, useProjects } from './queries';
import { api } from '@/lib/api';
import { keys, refreshTaskSearch } from '@/lib/query-client';
import { t } from '@/lib/i18n';
import { errorMessage } from '@/lib/error-message';
import type { Task, TaskList } from '@/lib/types';

type Entity = { kind: 'list'; list: TaskList } | { kind: 'task'; task: Task };
export function ContainerMoveDialog({
  entity,
  sourceProjectId,
  onClose,
}: {
  entity: Entity;
  sourceProjectId: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const projects = useProjects();
  const [projectId, setProjectId] = useState(entity.kind === 'task' ? sourceProjectId : '');
  const [listId, setListId] = useState('');
  const [statusId, setStatusId] = useState('');
  const lists = useLists(projectId);
  const targetList = lists.data?.find((list) => list.id === listId);
  const mutation = useMutation({
    mutationFn: async () => {
      if (entity.kind === 'list') return api.moveList(entity.list.id, projectId);
      return api.moveTaskToList(entity.task.id, listId, statusId);
    },
    onSuccess: async (result) => {
      if (entity.kind === 'task') client.setQueryData(keys.task(entity.task.id), result);
      await Promise.all([
        refreshTaskSearch(client),
        client.invalidateQueries({ queryKey: keys.overview }),
        client.invalidateQueries({ queryKey: ['activity'] }),
        client.invalidateQueries({ queryKey: keys.lists(sourceProjectId) }),
        client.invalidateQueries({ queryKey: keys.lists(projectId) }),
        client.invalidateQueries({ queryKey: keys.fields(projectId) }),
        client.invalidateQueries({ queryKey: keys.tags(projectId) }),
        client.invalidateQueries({ queryKey: ['task'] }),
        client.invalidateQueries({
          queryKey: keys.tasks(entity.kind === 'task' ? entity.task.listId : entity.list.id),
        }),
        ...(entity.kind === 'task'
          ? [client.invalidateQueries({ queryKey: keys.tasks(listId) })]
          : []),
      ]);
      await navigate({
        to: '/projects/$projectId/lists/$listId',
        params: {
          projectId:
            'projectCode' in result ? result.projectCode : projectRouteReference(client, projectId),
          listId: entity.kind === 'list' ? entity.list.id : listId,
        },
        search: () => ({}),
      });
      onClose();
    },
  });
  const name = entity.kind === 'list' ? entity.list.name : entity.task.title;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('moveEntity', { name })}</DialogTitle>
          <DialogDescription>{t('moveEntityDescription')}</DialogDescription>
        </DialogHeader>
        <Label htmlFor="move-project">{t('m304')}</Label>
        <CompactSelect
          id="move-project"
          value={projectId}
          disabled={mutation.isPending || projects.isPending || projects.isError}
          onChange={(event) => {
            setProjectId(event.target.value);
            setListId('');
            setStatusId('');
          }}
        >
          <option value="">{t('chooseProject')}</option>
          {projects.data
            ?.filter((project) => entity.kind === 'task' || project.id !== sourceProjectId)
            .map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
        </CompactSelect>
        {entity.kind === 'task' && (
          <>
            <Label htmlFor="move-list">{t('m306')}</Label>
            <CompactSelect
              id="move-list"
              value={listId}
              disabled={mutation.isPending || !projectId || lists.isPending || lists.isError}
              onChange={(event) => {
                setListId(event.target.value);
                setStatusId('');
              }}
            >
              <option value="">{t('chooseList')}</option>
              {lists.data
                ?.filter((list) => list.id !== entity.task.listId)
                .map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.name}
                  </option>
                ))}
            </CompactSelect>
            <Label htmlFor="move-status">{t('m246')}</Label>
            <CompactSelect
              id="move-status"
              value={statusId}
              disabled={mutation.isPending || !targetList}
              onChange={(event) => setStatusId(event.target.value)}
            >
              <option value="">{t('m241')}</option>
              {targetList?.statuses.map((status) => (
                <option key={status.id} value={status.id}>
                  {status.name}
                </option>
              ))}
            </CompactSelect>
          </>
        )}
        {(projects.isError || (projectId && lists.isError)) && (
          <Button
            variant="outline"
            onClick={() => {
              void projects.refetch();
              if (projectId) void lists.refetch();
            }}
          >
            {t('m052')}
          </Button>
        )}
        {mutation.isError && (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(mutation.error)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={mutation.isPending} onClick={onClose}>
            {t('m086')}
          </Button>
          <Button
            disabled={
              mutation.isPending ||
              projects.isError ||
              !projectId ||
              (entity.kind === 'task' && (!targetList || !statusId || lists.isError))
            }
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? t('m050') : t('moveAction')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
