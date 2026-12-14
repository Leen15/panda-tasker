import { UserAvatar } from '../users/user-avatar';
import { ProjectMenu } from './project-menu';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { toast } from 'sonner';
import { errorMessage } from '@/lib/error-message';
import { NOTIFICATION_KEY } from '../users/queries';
import { getLocale, setLocale, t } from '@/lib/i18n';
import { useContext } from '../users/queries';
import { PwaPrompt } from '../pwa/pwa-prompt';
import { TaskDrawer } from '../tasks/task-detail';
import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import { useTheme } from 'next-themes';
import {
  Archive,
  ChevronRight,
  FolderClosed,
  List as ListIcon,
  MoreHorizontal,
  Plus,
  Sun,
  Moon,
  Monitor,
  Pencil,
  Settings,
  Languages,
  ShieldCheck,
  ChevronsUpDown,
  LogOut,
} from 'lucide-react';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import type { Project } from '@/lib/types';
import { colorValue } from '@/lib/format';
import { EntityDialog, type EntityAction } from './entity-dialogs';
import { useLists, useProjects } from './queries';
import { QueryError } from '../shared/feedback';
import { TitleRenameProvider } from '../shared/entity-title';
import { GlobalTaskSearch } from './global-task-search';

function readExpanded(): Record<string, boolean> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem('panda-expanded') ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, boolean] => typeof entry[1] === 'boolean'
      )
    );
  } catch {
    return {};
  }
}
function ProjectTree({
  project,
  onAction,
}: {
  project: Project;
  onAction: (action: EntityAction) => void;
}) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [, section, reference, child] = path.split('/');
  const isCurrentProject =
    section === 'projects' &&
    (reference === project.id || reference?.toUpperCase() === project.code);
  const [isExpanded, setExpanded] = useState(() => readExpanded()[project.id] ?? isCurrentProject);
  const lists = useLists(project.id);
  const toggle = () => {
    const next = !isExpanded;
    setExpanded(next);
    localStorage.setItem(
      'panda-expanded',
      JSON.stringify({ ...readExpanded(), [project.id]: next })
    );
  };
  return (
    <Collapsible open={isExpanded}>
      <SidebarMenuItem>
        <div className="flex items-center">
          <button
            className="text-muted-foreground z-10 rounded p-1 hover:bg-accent"
            aria-label={t('m361', { v0: project.name })}
            aria-expanded={isExpanded}
            onClick={toggle}
          >
            <ChevronRight
              className={`size-3 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
            />
          </button>
          <SidebarMenuButton asChild isActive={isCurrentProject && !child} className="pr-8">
            <Link to="/projects/$projectId" params={{ projectId: project.code }}>
              <FolderClosed style={{ color: colorValue(project.color) }} />
              <span>{project.name}</span>
            </Link>
          </SidebarMenuButton>
        </div>
        <ProjectMenu project={project} onAction={onAction}>
          <SidebarMenuAction aria-label={t('m362', { v0: project.name })} showOnHover>
            <MoreHorizontal />
          </SidebarMenuAction>
        </ProjectMenu>
        <CollapsibleContent>
          <SidebarMenuSub>
            {lists.isError && (
              <li>
                <button onClick={() => void lists.refetch()} className="text-destructive text-xs">
                  {t('m366')}{' '}
                </button>
              </li>
            )}
            {lists.data?.map((list) => (
              <SidebarMenuSubItem key={list.id}>
                <SidebarMenuSubButton
                  asChild
                  isActive={path.endsWith(`/lists/${list.id}`)}
                  className="pr-7"
                >
                  <Link
                    to="/projects/$projectId/lists/$listId"
                    params={{ projectId: project.code, listId: list.id }}
                  >
                    <ListIcon className="text-muted-foreground" />
                    <span>{list.name}</span>
                  </Link>
                </SidebarMenuSubButton>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      className="text-muted-foreground absolute top-1 right-1 rounded p-0.5 hover:bg-accent"
                      aria-label={t('m367', { v0: list.name })}
                    >
                      <MoreHorizontal className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem
                      onSelect={() =>
                        onAction({
                          kind: 'list',
                          mode: 'rename',
                          id: list.id,
                          projectId: project.id,
                          name: list.name,
                        })
                      }
                    >
                      <Pencil />
                      {t('renameList')}{' '}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() =>
                        onAction({
                          kind: 'list',
                          mode: 'archive',
                          id: list.id,
                          projectId: project.id,
                          name: list.name,
                        })
                      }
                    >
                      <Archive />
                      {t('m145')}{' '}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </SidebarMenuSubItem>
            ))}
            {!lists.isPending && !lists.data?.length && !lists.isError && (
              <li className="text-muted-foreground px-2 py-1 text-xs">{t('m369')}</li>
            )}
            <li>
              <button
                className="text-muted-foreground flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-accent"
                onClick={() => onAction({ kind: 'list', mode: 'create', projectId: project.id })}
              >
                <Plus className="size-3" />
                {t('m363')}{' '}
              </button>
            </li>
          </SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}
function SidebarRouteCloser() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { setOpenMobile } = useSidebar();
  useEffect(() => setOpenMobile(false), [pathname, setOpenMobile]);
  return null;
}
function AppShellContent() {
  const projects = useProjects();
  const context = useContext();
  const [action, setAction] = useState<EntityAction | null>(null);
  const { theme, setTheme } = useTheme();
  const client = useQueryClient();
  const preferences = useQuery({
    queryKey: NOTIFICATION_KEY,
    queryFn: api.notificationPreferences,
    enabled: !!context.data,
  });
  const language = useMutation({
    scope: { id: 'notification-preferences' },
    mutationFn: (value: 'en' | 'it') => api.saveNotificationPreferences({ language: value }),
    onSuccess: (data) => {
      client.setQueryData(NOTIFICATION_KEY, data);
      setLocale(data.language);
      void client.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const recipientLanguage = preferences.data?.language;
  const hasSyncedLanguage = useRef(false);
  const saveLanguage = language.mutate;
  useEffect(() => {
    if (!recipientLanguage || hasSyncedLanguage.current) return;
    hasSyncedLanguage.current = true;
    if (recipientLanguage !== getLocale()) saveLanguage(getLocale());
  }, [recipientLanguage, saveLanguage]);
  return (
    <SidebarProvider>
      <SidebarRouteCloser />
      <Sidebar collapsible="offcanvas">
        <SidebarHeader className="p-5">
          <Link to="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <img src="/logo.svg" alt="" className="size-7 shrink-0" />
            {t('m370')}{' '}
          </Link>
          <p className="text-muted-foreground mt-2 text-xs">{t('m371')}</p>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel className="flex justify-between tracking-wider uppercase">
              {t('m372')}{' '}
              {context.data?.isAdmin && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('m373')}
                  onClick={() => setAction({ kind: 'project', mode: 'create' })}
                >
                  <Plus />
                </Button>
              )}
            </SidebarGroupLabel>
            {projects.isError ? (
              <QueryError retry={projects.refetch} />
            ) : (
              <SidebarMenu>
                {projects.data?.map((project) => (
                  <ProjectTree key={project.id} project={project} onAction={setAction} />
                ))}
              </SidebarMenu>
            )}
            {projects.isPending && (
              <p className="text-muted-foreground px-2 py-4 text-xs">{t('m374')}</p>
            )}
            {projects.data?.length === 0 && (
              <p className="text-muted-foreground px-2 py-4 text-xs">
                {context.data?.isAdmin ? t('m375') : t('m376')}
              </p>
            )}
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter className="border-t p-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                aria-label={t('userMenu')}
                className="h-14 w-full justify-start gap-3 px-2 text-left"
              >
                {context.data && (
                  <UserAvatar
                    userId={context.data.userId}
                    name={context.data.name}
                    className="size-8 text-xs"
                  />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{context.data?.name}</span>
                  <span className="block truncate text-xs font-normal text-muted-foreground">
                    {context.data?.email}
                  </span>
                </span>
                <ChevronsUpDown className="size-3.5 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              side="top"
              align="start"
              className="w-60 [&_[role=menuitem]]:min-h-9"
            >
              <DropdownMenuItem asChild>
                <Link to="/settings/notifications">
                  <Settings />
                  {t('notificationSettings')}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuSub>
                <DropdownMenuSubTrigger disabled={language.isPending}>
                  <Languages />
                  {t('language')}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuRadioGroup
                    value={getLocale()}
                    onValueChange={(value) => language.mutate(value === 'it' ? 'it' : 'en')}
                  >
                    <DropdownMenuRadioItem value="en">{t('localeEnglish')}</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="it">{t('localeItalian')}</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Sun />
                  {t('m378')}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuRadioGroup value={theme ?? 'system'} onValueChange={setTheme}>
                    <DropdownMenuRadioItem value="light">
                      <Sun />
                      {t('m380')}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="dark">
                      <Moon />
                      {t('m379')}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="system">
                      <Monitor />
                      {t('m381')}
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              {context.data?.isAdmin && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link to="/admin/system-settings">
                      <Settings />
                      {t('systemSettings')}
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to="/admin/users">
                      <ShieldCheck />
                      {t('m357')}
                    </Link>
                  </DropdownMenuItem>
                </>
              )}
              {context.data?.logoutUrl && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <a href={context.data.logoutUrl}>
                      <LogOut />
                      {t('signOut')}
                    </a>
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset className="min-w-0">
        <header className="flex h-12 shrink-0 items-center gap-3 border-b px-5">
          <SidebarTrigger aria-label={t('m382')} />
          {context.data && (
            <GlobalTaskSearch key={context.data.userId} userId={context.data.userId} />
          )}
        </header>
        <Outlet />
        <TaskDrawer />
        <PwaPrompt />
      </SidebarInset>
      {action && (
        <EntityDialog
          key={`${action.mode}-${action.id ?? action.projectId ?? action.kind}`}
          action={action}
          onClose={() => setAction(null)}
        />
      )}
    </SidebarProvider>
  );
}

export function AppShell() {
  return (
    <TitleRenameProvider>
      <AppShellContent />
    </TitleRenameProvider>
  );
}
