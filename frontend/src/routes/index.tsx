import { t } from '@/lib/i18n';
import {
  NotificationSettingsPage,
  SystemSettingsPage,
} from '@/features/users/notification-settings';
import { AdminPage } from '@/features/users/admin-page';
import { viewSearch } from '@/lib/view-query';
import { createRootRoute, createRoute, createRouter, Link } from '@tanstack/react-router';
import { TaskPage } from '@/features/tasks/task-detail';
import { AppShell } from '@/features/workspace/app-shell';
import { WorkspaceHome } from '@/features/workspace/workspace-home';
import { ProjectView, ListView } from '@/features/workspace/workspace-views';

declare module '@tanstack/react-router' {
  interface HistoryState {
    taskSearchOrigin?: string;
  }
}

const rootRoute = createRootRoute({
  component: AppShell,
  notFoundComponent: () => (
    <p className="p-10">
      {t('m021')} <Link to="/">{t('m022')}</Link>
    </p>
  ),
});
const adminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/users',
  component: AdminPage,
});
const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings/notifications',
  component: NotificationSettingsPage,
});
const systemSettingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin/system-settings',
  component: SystemSettingsPage,
});
const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: WorkspaceHome,
});
const projectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId',
  component: ProjectView,
  validateSearch: viewSearch,
});
const listRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/lists/$listId',
  component: ListView,
  validateSearch: viewSearch,
});
const taskRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tasks/$taskId',
  component: TaskPage,
});
export const router = createRouter({
  routeTree: rootRoute.addChildren([
    homeRoute,
    projectRoute,
    listRoute,
    taskRoute,
    adminRoute,
    settingsRoute,
    systemSettingsRoute,
  ]),
});
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
