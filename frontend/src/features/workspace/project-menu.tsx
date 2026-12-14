import { useRef, useState, type ReactElement } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Archive, GripVertical, Hash, Palette, Pencil, Plus, Tags } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { t } from '@/lib/i18n';
import type { Project } from '@/lib/types';
import { useContext } from '../users/queries';
import { useTitleRename } from '../shared/title-rename';
import { TagManager } from '../tasks/tag-manager';
import type { EntityAction } from './entity-dialogs';
import { ListOrder } from './list-order';
import { useLists } from './queries';
import { Loading, QueryError } from '../shared/feedback';

export function ProjectMenu({
  project,
  onAction,
  children,
}: {
  project: Project;
  onAction: (action: EntityAction) => void;
  children: ReactElement;
}) {
  const navigate = useNavigate();
  const rename = useTitleRename();
  const isRenaming = useRef(false);
  const [isManagingTags, setManagingTags] = useState(false);
  const [isReorderingLists, setReorderingLists] = useState(false);
  const lists = useLists(project.id);
  const context = useContext();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-60 min-w-0 max-w-(--radix-dropdown-menu-content-available-width)"
          onCloseAutoFocus={(event) => {
            if (!isRenaming.current) return;
            event.preventDefault();
            isRenaming.current = false;
            rename.request({ kind: 'project', id: project.id });
          }}
        >
          <DropdownMenuItem
            onSelect={() => onAction({ kind: 'list', mode: 'create', projectId: project.id })}
          >
            <Plus />
            {t('m363')}{' '}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              isRenaming.current = true;
              void navigate({ to: '/projects/$projectId', params: { projectId: project.code } });
            }}
          >
            <Pencil />
            {t('renameProject')}{' '}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() =>
              onAction({
                kind: 'project',
                mode: 'color',
                id: project.id,
                name: project.name,
                color: project.color,
              })
            }
          >
            <Palette />
            {t('changeProjectColor')}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={lists.isPending || (lists.data?.length ?? 0) < 2}
            onSelect={() => setReorderingLists(true)}
          >
            <GripVertical />
            {t('reorderLists')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setManagingTags(true)}>
            <Tags />
            {t('m257')}{' '}
          </DropdownMenuItem>
          {context.data?.isAdmin && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() =>
                  onAction({
                    kind: 'project',
                    mode: 'code',
                    id: project.id,
                    name: project.name,
                    code: project.code,
                  })
                }
              >
                <Hash />
                {t('changeProjectCode')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  onAction({
                    kind: 'project',
                    mode: 'archive',
                    id: project.id,
                    name: project.name,
                  })
                }
              >
                <Archive />
                {t('m365')}{' '}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={isReorderingLists} onOpenChange={setReorderingLists}>
        <DialogContent>
          <DialogTitle>{t('reorderLists')}</DialogTitle>
          <DialogDescription>{t('reorderListsHint')}</DialogDescription>
          {lists.isPending ? (
            <Loading />
          ) : lists.isError ? (
            <QueryError retry={lists.refetch} />
          ) : (
            <div className="max-h-[60dvh] overflow-y-auto">
              <ListOrder
                projectId={project.id}
                projectCode={project.code}
                lists={lists.data ?? []}
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
      {isManagingTags && (
        <TagManager projectId={project.id} onClose={() => setManagingTags(false)} />
      )}
    </>
  );
}
