import { UserAvatar } from './user-avatar';
import { ProjectMembershipEditor } from './project-membership-editor';
import { SettingsHeader } from '../shared/settings-header';
import { Switch } from '@/components/ui/switch';
import { Users } from 'lucide-react';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { Link } from '@tanstack/react-router';
import { errorMessage } from '@/lib/error-message';
import { intlLocale } from '@/lib/i18n';
import { t } from '@/lib/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { keys } from '@/lib/query-client';
import type { User } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogDescription,
} from '@/components/ui/dialog';
import { Loading, QueryError } from '../shared/feedback';
import { useContext } from './queries';

function MembershipEditor({
  user,
  projects,
}: {
  user: User;
  projects: { id: string; name: string }[];
}) {
  const [ids, setIds] = useState(user.projectIds ?? []);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () => api.setMemberships(user.id, ids),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['users'] });
      await client.invalidateQueries({ queryKey: ['members'] });
    },
  });
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">
        {t('m343')} {user.name}
      </p>
      {projects.map((project) => (
        <label className="flex min-h-11 items-center gap-3 text-sm" key={project.id}>
          <Checkbox
            checked={ids.includes(project.id)}
            onCheckedChange={(checked) =>
              setIds((previous) =>
                checked ? [...previous, project.id] : previous.filter((id) => id !== project.id)
              )
            }
          />
          {project.name}
        </label>
      ))}
      {!projects.length && <p>{t('m344')}</p>}
      <Button disabled={save.isPending} onClick={() => save.mutate()}>
        {t('m345')}{' '}
      </Button>
      {save.isSuccess && <p role="status">{t('m346')}</p>}
      {save.isError && <p role="alert">{errorMessage(save.error)}</p>}
    </div>
  );
}
export function AdminUsers() {
  const users = useQuery({ queryKey: ['users'], queryFn: api.users });
  const projects = useQuery({ queryKey: keys.projects, queryFn: () => api.projects() });
  const [editing, setEditing] = useState<string | null>(null);
  const client = useQueryClient();
  const update = useMutation({
    mutationFn: ({ id, ...changes }: { id: string; isAdmin?: boolean; isActive?: boolean }) =>
      api.updateUser(id, changes),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['users'] });
      await client.invalidateQueries({ queryKey: ['members'] });
      await client.invalidateQueries({ queryKey: ['context'] });
    },
  });
  if (users.isPending || projects.isPending) return <Loading />;
  if (users.isError || projects.isError)
    return (
      <QueryError
        retry={() => {
          void users.refetch();
          void projects.refetch();
        }}
      />
    );
  const user = users.data.find((u) => u.id === editing);
  return (
    <div className="space-y-4">
      {update.isError && (
        <p role="alert" className="text-destructive">
          {errorMessage(update.error)}
        </p>
      )}
      <table
        aria-label={t('m357')}
        className="block w-full table-fixed border-separate border-spacing-0 md:table"
      >
        <thead className="hidden text-left text-xs text-muted-foreground md:table-header-group">
          <tr>
            <th scope="col" className="w-[30%] border-b p-3 font-medium">
              {t('m392')}
            </th>
            <th scope="col" className="w-[30%] border-b p-3 font-medium">
              {t('userActivity')}
            </th>
            <th scope="col" className="border-b p-3 font-medium">
              {t('userAccess')}
            </th>
          </tr>
        </thead>
        <tbody className="block space-y-3 md:table-row-group md:space-y-0">
          {users.data.map((u) => (
            <tr
              key={u.id}
              data-user-id={u.id}
              className="block rounded-lg border p-3 md:table-row md:rounded-none md:border-0 md:p-0"
            >
              <td className="block min-w-0 md:table-cell md:border-b md:p-3 md:align-top">
                <div className="flex min-w-0 items-center gap-3">
                  <UserAvatar userId={u.id} name={u.name} className="size-9 text-xs" />
                  <div className="min-w-0 flex-1">
                    <p title={u.name} className="truncate font-medium">
                      {u.name}
                    </p>
                    <p title={u.email} className="truncate text-xs text-muted-foreground">
                      {u.email}
                    </p>
                  </div>
                </div>
              </td>
              <td className="mt-3 block text-xs text-muted-foreground md:mt-0 md:table-cell md:border-b md:p-3 md:align-top">
                <p>
                  {u.lastLoginAt
                    ? t('m347', { v0: new Date(u.lastLoginAt).toLocaleString(intlLocale()) })
                    : t('m348')}
                </p>
                <p className="mt-1">
                  {t('notifications')}:{' '}
                  {t(
                    u.taskEmailMode === 'off'
                      ? 'emailOff'
                      : u.taskEmailMode === 'all'
                        ? 'emailAll'
                        : 'emailAssigned'
                  )}{' '}
                  · {t('dueReminders')}: {u.dueReminders ? '✓' : t('emailOff')}
                </p>
              </td>
              <td className="mt-3 block md:mt-0 md:table-cell md:border-b md:p-3 md:align-top">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <Switch
                      aria-label={t('m349', { v0: u.email })}
                      checked={u.isActive}
                      disabled={update.isPending}
                      onCheckedChange={(isActive) => update.mutate({ id: u.id, isActive })}
                    />
                    {t('m152')}
                  </label>
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <Switch
                      aria-label={t('m350', { v0: u.email })}
                      checked={u.isAdmin}
                      disabled={update.isPending}
                      onCheckedChange={(isAdmin) => update.mutate({ id: u.id, isAdmin })}
                    />
                    {t('m351')}
                  </label>
                  <Button variant="outline" onClick={() => setEditing(u.id)}>
                    {t('m353')}
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Dialog
        open={!!user}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('m354')}</DialogTitle>
            <DialogDescription>{t('m355')} </DialogDescription>
          </DialogHeader>
          {user && <MembershipEditor key={user.id} user={user} projects={projects.data} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
export function AdminPage() {
  const context = useContext();
  if (!context.data?.isAdmin) return <main className="p-6">{t('m356')}</main>;
  return (
    <main className="mx-auto w-full max-w-5xl p-5 md:p-10">
      <SettingsHeader title={t('m357')} />
      <p className="mt-2 mb-6 text-sm text-muted-foreground">{t('m358')} </p>
      <Button variant="outline" className="mb-6" asChild>
        <Link to="/admin/system-settings">{t('systemSettings')}</Link>
      </Button>
      <AdminUsers />
    </main>
  );
}
export function ProjectMembers({ projectId }: { projectId: string }) {
  const context = useContext();
  const [open, setOpen] = useState(false);
  if (!context.data?.isAdmin) return null;
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('m359')}
            onClick={() => setOpen(true)}
          >
            <Users />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t('m359')}</TooltipContent>
      </Tooltip>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t('m359')}</DialogTitle>
            <DialogDescription>{t('m360')} </DialogDescription>
          </DialogHeader>
          <ProjectMembershipEditor projectId={projectId} />
        </DialogContent>
      </Dialog>
    </>
  );
}
