import { t } from '@/lib/i18n';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Check } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, ApiError } from '@/lib/api';
import { PROJECT_COLORS, colorLabel, tagStyle } from '@/lib/format';
import { keys } from '@/lib/query-client';
import type { Project, TaskList } from '@/lib/types';
import { projectRouteReference, useListChange, useProjectChange } from './queries';

export type EntityAction =
  | {
      kind: 'project' | 'list';
      mode: 'create' | 'rename' | 'archive';
      id?: string;
      projectId?: string;
      name?: string;
    }
  | { kind: 'project'; mode: 'color'; id: string; projectId?: never; name: string; color: string }
  | { kind: 'project'; mode: 'code'; id: string; projectId?: never; name: string; code: string };

export function EntityDialog({ action, onClose }: { action: EntityAction; onClose: () => void }) {
  const isEditingColor = action.mode === 'color';
  const isEditingCode = action.mode === 'code';
  const showsCode = isEditingCode || (action.kind === 'project' && action.mode === 'create');
  const showsColorPicker =
    isEditingColor || (action.kind === 'project' && action.mode === 'create');
  const initialColor = (isEditingColor && action.color) || 'slate';
  const [name, setName] = useState(action.name ?? '');
  const [color, setColor] = useState(initialColor);
  const [code, setCode] = useState(isEditingCode ? action.code : '');
  const validCode = /^[A-Z][A-Z0-9]{0,5}$/.test(code.trim());
  const canSubmit = isEditingCode
    ? validCode && code.trim() !== action.code
    : isEditingColor
      ? color !== initialColor
      : Boolean(name.trim()) && (!showsCode || !code.trim() || validCode);
  const client = useQueryClient();
  const navigate = useNavigate();
  const projectChange = useProjectChange();
  const listChange = useListChange(action.projectId ?? '');
  const mutation = useMutation({
    mutationFn: async () => {
      if (action.mode === 'color') {
        await projectChange.mutateAsync({ id: action.id, color });
        return;
      }
      if (action.mode === 'code') {
        await projectChange.mutateAsync({ id: action.id, code: code.trim() });
        return;
      }
      if (action.mode === 'create') {
        if (action.kind === 'project') {
          const project = await api.createProject(name.trim(), color, code.trim() || undefined);
          client.setQueryData<Project[]>(keys.projects, (rows) => [...(rows ?? []), project]);
          await navigate({ to: '/projects/$projectId', params: { projectId: project.code } });
        } else if (action.projectId) {
          const list = await api.createList(action.projectId, name.trim());
          client.setQueryData<TaskList[]>(keys.lists(action.projectId), (rows) => [
            ...(rows ?? []),
            list,
          ]);
          await navigate({
            to: '/projects/$projectId/lists/$listId',
            params: { projectId: projectRouteReference(client, action.projectId), listId: list.id },
          });
        }
        return;
      }
      if (!action.id) return;
      const input = {
        id: action.id,
        ...(action.mode === 'archive' ? { archive: true } : { name: name.trim() }),
      };
      if (action.kind === 'project') await projectChange.mutateAsync(input);
      else await listChange.mutateAsync(input);
      if (action.mode === 'archive') await navigate({ to: '/' });
    },
    onSuccess: onClose,
  });
  const noun = action.kind === 'project' ? t('projectNoun') : t('listNoun');
  if (action.mode === 'archive')
    return (
      <AlertDialog
        open
        onOpenChange={(open) => {
          if (!open && !mutation.isPending) onClose();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('m383')} {action.name}
              {t('m384')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('m385')} {noun} {t('m386')}{' '}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {mutation.isError && (
            <p role="alert" className="text-destructive">
              {t('m387')}{' '}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={mutation.isPending}>{t('m086')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={mutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                mutation.mutate();
              }}
            >
              {t('m232')}{' '}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  const title = isEditingColor
    ? t('changeProjectColor')
    : isEditingCode
      ? t('changeProjectCode')
      : `${action.mode === 'create' ? t('m388') : t('m389')} ${noun}`;
  const palette = PROJECT_COLORS.includes(initialColor)
    ? PROJECT_COLORS
    : [initialColor, ...PROJECT_COLORS];
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) onClose();
      }}
    >
      <DialogContent
        className={showsColorPicker ? 'max-h-[calc(100dvh-2rem)] overflow-y-auto' : undefined}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {isEditingColor
              ? t('changeProjectColorHint', { name: action.name })
              : isEditingCode
                ? t('changeProjectCodeHint')
                : action.mode === 'create'
                  ? t('m390', { v0: noun })
                  : t('m391')}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit && !mutation.isPending) mutation.mutate();
          }}
        >
          {!isEditingColor && !isEditingCode && (
            <div className="space-y-2">
              <Label htmlFor="entity-name">{t('m392')}</Label>
              <Input
                id="entity-name"
                autoFocus
                required
                maxLength={160}
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={mutation.isPending}
              />
            </div>
          )}
          {showsCode && (
            <div className="space-y-2">
              <Label htmlFor="entity-code">{t('projectCode')}</Label>
              <Input
                id="entity-code"
                autoFocus={isEditingCode}
                autoCapitalize="characters"
                autoComplete="off"
                maxLength={6}
                required={isEditingCode}
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                disabled={mutation.isPending}
                aria-describedby="entity-code-hint"
              />
              <p id="entity-code-hint" className="text-xs text-muted-foreground">
                {t(isEditingCode ? 'projectCodeFormat' : 'projectCodeOptional')}
              </p>
            </div>
          )}
          {showsColorPicker && (
            <fieldset disabled={mutation.isPending}>
              <legend className="text-sm font-medium">
                {t('m267')}
                <span aria-hidden="true" className="ml-2 text-xs font-normal text-muted-foreground">
                  {colorLabel(color)}
                </span>
              </legend>
              <div className="mt-2 grid grid-cols-5 gap-1 sm:grid-cols-10">
                {palette.map((option) => (
                  <label
                    key={option}
                    title={colorLabel(option)}
                    className="grid min-h-11 cursor-pointer place-items-center"
                  >
                    <input
                      type="radio"
                      name="project-color"
                      value={option}
                      aria-label={colorLabel(option)}
                      checked={color === option}
                      onChange={() => setColor(option)}
                      className="peer sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className="grid size-6 place-items-center rounded-full ring-offset-2 ring-offset-background peer-checked:ring-2 peer-checked:ring-ring peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ring peer-disabled:opacity-50"
                      style={tagStyle(option)}
                    >
                      {color === option && <Check className="size-3.5" />}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {mutation.isError && (
            <p role="alert" className="text-destructive text-xs">
              {mutation.error instanceof ApiError &&
              mutation.error.errorCode === 'PROJECT_CODE_TAKEN'
                ? t('error.PROJECT_CODE_TAKEN')
                : t('m174')}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={!canSubmit || mutation.isPending}>
            {mutation.isPending ? t('m050') : isEditingColor ? t('saveProjectColor') : title}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
