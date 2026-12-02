import { useState } from 'react';
import { ChevronsUpDown } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/error-message';
import { t } from '@/lib/i18n';
import type { User } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Command,
  CommandInput,
  CommandList,
  CommandItem,
  CommandEmpty,
} from '@/components/ui/command';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog';
import { UserAvatar } from './user-avatar';
import { Loading, QueryError } from '../shared/feedback';

export function ProjectMembershipEditor({ projectId }: { projectId: string }) {
  const users = useQuery({ queryKey: ['users'], queryFn: api.users });
  const client = useQueryClient();
  const [isPickerOpen, setPickerOpen] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [removingUser, setRemovingUser] = useState<User | null>(null);
  const save = useMutation({
    mutationFn: ({ user, isMember }: { user: User; isMember: boolean }) =>
      api.setMemberships(
        user.id,
        isMember
          ? [...new Set([...(user.projectIds ?? []), projectId])]
          : (user.projectIds ?? []).filter((id) => id !== projectId)
      ),
    onSuccess: async () => {
      // Revoking access also removes assignments and adds task activity.
      await Promise.all(
        ['users', 'members', 'tasks', 'task', 'activity', 'workspace-overview'].map((key) =>
          client.invalidateQueries({ queryKey: [key] })
        )
      );
    },
  });
  if (users.isPending) return <Loading />;
  if (users.isError) return <QueryError retry={() => void users.refetch()} />;
  const byName = (a: User, b: User) =>
    a.name.localeCompare(b.name) || a.email.localeCompare(b.email);
  const members = users.data
    .filter((u) => !u.isAdmin && u.projectIds?.includes(projectId))
    .sort(byName);
  const admins = users.data.filter((u) => u.isAdmin && u.isActive).sort(byName);
  const others = users.data
    .filter((u) => !u.isAdmin && u.isActive && !u.projectIds?.includes(projectId))
    .sort(byName);
  const selected = others.find((u) => u.id === selectedId);
  return (
    <div className="max-h-[65vh] space-y-4 overflow-y-auto">
      <div className="flex items-center gap-2">
        <Popover open={isPickerOpen} onOpenChange={setPickerOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              role="combobox"
              aria-expanded={isPickerOpen}
              aria-label={t('addProjectUsers')}
              disabled={save.isPending || !others.length}
              className="min-w-0 flex-1 justify-between"
            >
              <span className="truncate">
                {selected
                  ? selected.name
                  : t(others.length ? 'selectProjectUser' : 'noOtherProjectUsers')}
              </span>
              <ChevronsUpDown className="size-4 shrink-0" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-80 max-w-[calc(100vw-2rem)] p-0" align="start">
            <Command>
              <CommandInput placeholder={t('m113')} />
              <CommandList>
                <CommandEmpty>{t('noMatchingProjectUsers')}</CommandEmpty>
                {others.map((user) => (
                  <CommandItem
                    key={user.id}
                    value={`${user.name} ${user.email}`}
                    onSelect={() => {
                      setSelectedId(user.id);
                      setPickerOpen(false);
                    }}
                  >
                    <UserAvatar userId={user.id} name={user.name} />
                    <span className="min-w-0">
                      <span className="block truncate">{user.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {user.email}
                      </span>
                    </span>
                  </CommandItem>
                ))}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
        <Button
          size="sm"
          disabled={save.isPending || !selected}
          onClick={() => {
            if (!selected) return;
            save.mutate({ user: selected, isMember: true }, { onSuccess: () => setSelectedId('') });
          }}
        >
          {t('addProjectUser')}
        </Button>
      </div>
      <section aria-label={t('projectAccess')}>
        <h3 className="text-sm font-semibold">{t('projectAccess')}</h3>
        <ul className="divide-y">
          {[...admins, ...members].map((user) => (
            <li key={user.id} className="flex min-h-11 items-center gap-2 py-3">
              <UserAvatar userId={user.id} name={user.name} />
              <div className="min-w-0 flex-1 text-sm">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="min-w-0 break-words font-medium [overflow-wrap:anywhere]">
                    {user.name}
                  </span>
                  <Badge variant={user.isAdmin ? 'secondary' : 'outline'}>
                    {t(user.isAdmin ? 'm351' : 'projectMemberRole')}
                  </Badge>
                </div>
                <p className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  {user.email}
                </p>
                {!user.isActive && (
                  <p className="text-xs text-muted-foreground">{t('projectUserInactive')}</p>
                )}
              </div>
              {!user.isAdmin && (
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  disabled={save.isPending}
                  aria-label={t('removeProjectUserLabel', { v0: user.email })}
                  onClick={() => {
                    save.reset();
                    setRemovingUser(user);
                  }}
                >
                  {t('removeProjectUser')}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {!admins.length && !members.length && (
          <p className="py-2 text-sm text-muted-foreground">{t('noProjectAccess')}</p>
        )}
      </section>
      <AlertDialog
        open={!!removingUser}
        onOpenChange={(open) => {
          if (!open && !save.isPending) setRemovingUser(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('removeProjectUserTitle', { v0: removingUser?.name })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('removeProjectUserConfirmation', { v0: removingUser?.name })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {save.isError && (
            <p role="alert" className="text-destructive">
              {errorMessage(save.error)}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={save.isPending}>{t('m086')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={save.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (!removingUser) return;
                save.mutate(
                  { user: removingUser, isMember: false },
                  { onSuccess: () => setRemovingUser(null) }
                );
              }}
            >
              {t('removeProjectUser')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {save.isPending && <p role="status">{t('projectMembershipSaving')}</p>}
      {save.isSuccess && <p role="status">{t('m346')}</p>}
      {save.isError && !removingUser && (
        <p role="alert" className="text-destructive">
          {errorMessage(save.error)}
        </p>
      )}
    </div>
  );
}
