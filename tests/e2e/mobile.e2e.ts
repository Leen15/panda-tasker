import { test, expect, chooseOption, assigneeFilter, addTaskInput } from './ui';
import { mkdir } from 'node:fs/promises';
import type { Project, TaskList, TaskDetail } from '../../frontend/src/lib/types';

test('M6 mobile: grouped cards, full-screen task, add, selection/bulk and PWA shell', async ({
  page,
  request,
}) => {
  let projectId: string | undefined;
  try {
    const project = (await (
      await request.post('/api/projects', { data: { name: `E2E M6 Mobile ${Date.now()}` } })
    ).json()) as Project;
    projectId = project.id;
    const list = (await (
      await request.post('/api/lists', { data: { projectId, name: 'E2E Mobile list' } })
    ).json()) as TaskList;
    const field = (await (
      await request.post(`/api/projects/${projectId}/fields`, {
        data: {
          name: 'E2E Ore',
          type: 'number',
          config: { precision: 2 },
          visibleInListId: list.id,
        },
      })
    ).json()) as { id: string };
    const refreshed = (await (await request.get(`/api/lists/${list.id}`)).json()) as TaskList;
    const column = refreshed.columns.find((c) => c.fieldId === field.id)!;
    expect(
      (
        await request.patch(`/api/lists/${list.id}/columns/${column.id}`, {
          data: { aggregation: 'sum' },
        })
      ).ok()
    ).toBeTruthy();
    const task = (await (
      await request.post('/api/tasks', {
        data: {
          listId: list.id,
          title: 'E2E Mobile task',
          dueDate: '2026-11-01',
          values: { [field.id]: '0.3' },
        },
      })
    ).json()) as TaskDetail;
    expect(task.assigneeIds).toHaveLength(1);
    await request.patch(`/api/tasks/${task.id}`, { data: { assigneeIds: [] } });
    await page.goto(`/projects/${project.id}/lists/${list.id}`);
    await expect(page.getByTestId('mobile-task-list')).toBeVisible();
    await expect(page.getByRole('table', { name: `Tasks in ${list.name}` })).toHaveCount(0);
    for (const width of [360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
      ).toBeTruthy();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: task.title, exact: true }).click();
    await expect(page).toHaveURL(`/tasks/${task.id}`);
    const status = page.getByRole('button', { name: `Status ${task.title}`, exact: true });
    await status.click();
    await page.getByRole('menuitem', { name: list.statuses[1].name, exact: true }).click();
    await expect
      .poll(
        async () =>
          ((await (await request.get(`/api/tasks/${task.id}`)).json()) as TaskDetail).statusId
      )
      .toBe(list.statuses[1].id);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    ).toBeTruthy();
    await mkdir('/tmp/codex-delegate', { recursive: true });
    await page.screenshot({ path: '/tmp/codex-delegate/pt-m6-mobile-task.png', fullPage: true });
    await page.goto(`/projects/${project.id}/lists/${list.id}`);
    const group = page.getByRole('region', {
      name: `Group ${list.statuses[0].name}`,
      exact: true,
    });
    const add = await addTaskInput(group, list.statuses[0].name);
    await add.fill('E2E Mobile added');
    await add.press('Enter');
    await expect(page.getByRole('button', { name: 'E2E Mobile added', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Assignees E2E Mobile added', exact: true }).click();
    const adminOption = page.getByRole('listbox').getByRole('option', { name: /E2E Admin/ });
    await adminOption.click();
    await adminOption.click();
    await page.keyboard.press('Escape');
    const currentUser = (await (await request.get('/api/context')).json()) as { userId: string };
    await assigneeFilter(page, currentUser.userId);
    await expect(page.getByRole('button', { name: task.title, exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'E2E Mobile added', exact: true })).toBeVisible();
    await assigneeFilter(page, '');
    await page.getByRole('button', { name: 'Select', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Select E2E Mobile added', exact: true }).check();
    const toolbar = page.getByRole('toolbar', { name: 'Bulk actions' });
    await expect(toolbar).toBeVisible();
    await toolbar.getByRole('button', { name: 'Change status', exact: true }).click();
    await chooseOption(
      page.getByRole('combobox', { name: `Status for ${list.name}`, exact: true }),
      list.statuses[1].id
    );
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
    await expect(toolbar).toHaveCount(0);
    await expect(
      page
        .getByRole('region', { name: `Group ${list.statuses[1].name}`, exact: true })
        .getByRole('button', { name: 'E2E Mobile added', exact: true })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Finish selection' }).click();
    await expect(page.getByLabel('List total', { exact: true })).toContainText('0.3');
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
    await page.screenshot({ path: '/tmp/codex-delegate/pt-m6-mobile-list.png', fullPage: true });
    const manifest = await request.get('/manifest.webmanifest');
    expect(manifest.ok()).toBeTruthy();
    expect(await manifest.json()).toMatchObject({ name: 'Panda Tasker', display: 'standalone' });
    for (const icon of ['/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'])
      expect((await request.get(icon)).headers()['content-type']).toContain('image/png');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL))
      .toContain('/sw.js');
    const cached = await page.evaluate(async () =>
      (
        await Promise.all(
          (await caches.keys()).map(async (name) =>
            (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname)
          )
        )
      ).flat()
    );
    expect(cached.length).toBeGreaterThan(0);
    expect(cached.some((path) => /^\/(api|mcp)(\/|$)/.test(path))).toBe(false);
    await page.getByRole('button', { name: 'Toggle sidebar' }).click();
    await page.getByRole('button', { name: 'User menu', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Administration', exact: true })).toBeVisible();
  } finally {
    if (projectId)
      expect((await request.post(`/api/projects/${projectId}/archive`)).ok()).toBeTruthy();
  }
});
