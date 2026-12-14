import { mkdir } from 'node:fs/promises';
import { test, expect, accountItem } from './ui';
import type { Project, TaskDetail, TaskList, User } from '../../frontend/src/lib/types';

test.use({ hasTouch: true });
test.beforeEach(async ({ page }) => {
  await mkdir('/tmp/codex-delegate', { recursive: true });
  await page.addInitScript(() => {
    localStorage.setItem('theme', 'dark');
    localStorage.setItem('panda-pwa-dismissed', 'true');
  });
});

test('UX6: settings navigation and responsive users at 360/390/430px and desktop', async ({
  page,
  request,
}) => {
  const users = (await (await request.get('/api/users')).json()) as User[];
  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: 'Administration', exact: true })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Name', exact: true })).toBeVisible();
  await page.screenshot({ path: '/tmp/codex-delegate/pt-ux6-admin-desktop.png' });
  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByRole('columnheader')).toHaveCount(0);
    for (const user of users) {
      const row = page.locator(`[data-user-id="${user.id}"]`);
      const email = row.getByTitle(user.email, { exact: true });
      await expect(email).toHaveCSS('text-overflow', 'ellipsis');
      await expect(email).toHaveCSS('white-space', 'nowrap');
      expect((await email.boundingBox())!.width).toBeGreaterThan(150);
      await expect(
        row.getByRole('switch', { name: `Active ${user.email}`, exact: true })
      ).toBeVisible();
      await expect(row.getByRole('button', { name: 'Manage projects', exact: true })).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    if (width === 390)
      await page.screenshot({ path: '/tmp/codex-delegate/pt-ux6-admin-mobile.png' });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('link', { name: 'System settings', exact: true }).click();
  const breadcrumb = page.getByRole('navigation', { name: 'Path' });
  await expect(breadcrumb).toContainText('Administration');
  await expect(breadcrumb).toContainText('System settings');
  await expect(page.getByLabel('Time of day', { exact: true })).toBeVisible();
  await page.screenshot({ path: '/tmp/codex-delegate/pt-ux6-settings.png' });
  await page.getByRole('link', { name: 'Back to Administration', exact: true }).click();
  await expect(page).toHaveURL('/admin/users');
  await page.getByRole('button', { name: 'Toggle sidebar', exact: true }).click();
  await accountItem(page, 'System settings');
  await expect(page).toHaveURL('/admin/system-settings');
  await page.goto('/settings/notifications');
  await page.getByRole('link', { name: 'Back to Workspace', exact: true }).click();
  await expect(page).toHaveURL('/');
});

test('UX6: explicit title renaming, identical status chips and outside clicks only dismiss', async ({
  page,
  request,
}) => {
  const projectResponse = await request.post('/api/projects', {
    data: { name: `E2E UX6 ${Date.now()}` },
  });
  expect(projectResponse.ok()).toBeTruthy();
  const project = (await projectResponse.json()) as Project;
  try {
    const list = (await (
      await request.post('/api/lists', {
        data: { projectId: project.id, name: 'E2E UX6 Delivery' },
      })
    ).json()) as TaskList;
    const tasks: TaskDetail[] = [];
    for (const title of ['E2E UX6 First task', 'E2E UX6 Other task']) {
      const response = await request.post('/api/tasks', { data: { listId: list.id, title } });
      expect(response.ok()).toBeTruthy();
      tasks.push((await response.json()) as TaskDetail);
    }
    const url = `/projects/${project.id}/lists/${list.id}`;
    await page.goto(url);
    const listTitle = page.getByRole('heading', { level: 2, name: list.name, exact: true });
    await listTitle.click();
    await expect(page.getByRole('textbox', { name: 'List name', exact: true })).toHaveCount(0);
    const renameList = async () => {
      await page.getByRole('button', { name: 'List actions', exact: true }).click();
      await page.getByRole('button', { name: 'Rename list', exact: true }).click();
      return page.getByRole('textbox', { name: 'List name', exact: true });
    };
    const cancelled = await renameList();
    await cancelled.fill('E2E UX6 Cancelled');
    await cancelled.press('Escape');
    await expect(listTitle).toBeVisible();
    const saved = await renameList();
    await saved.fill('E2E UX6 Renamed list');
    await saved.press('Enter');
    await expect
      .poll(
        async () => ((await (await request.get(`/api/lists/${list.id}`)).json()) as TaskList).name
      )
      .toBe('E2E UX6 Renamed list');
    await page.reload();
    await expect(
      page.getByRole('heading', { level: 2, name: 'E2E UX6 Renamed list' })
    ).toBeVisible();
    const chip = page.locator(`[data-task-id="${tasks[0].id}"]`).getByTestId('task-status-chip');
    const desktopStyle = await chip.evaluate((element) => {
      const s = getComputedStyle(element);
      return {
        height: s.height,
        radius: s.borderRadius,
        size: s.fontSize,
        transform: s.textTransform,
        color: s.color,
        background: s.backgroundColor,
      };
    });
    expect(desktopStyle).toMatchObject({
      height: '24px',
      radius: '4px',
      size: '11px',
      transform: 'uppercase',
    });
    for (const width of [1512, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect(page.getByTestId('mobile-task-list')).toHaveCount(width === 1512 ? 0 : 1);
      await expect(chip).toBeVisible();
      await expect
        .poll(() =>
          chip.evaluate((element) => {
            const s = getComputedStyle(element);
            return {
              height: s.height,
              radius: s.borderRadius,
              size: s.fontSize,
              transform: s.textTransform,
              color: s.color,
              background: s.backgroundColor,
            };
          })
        )
        .toEqual(desktopStyle);
      const other = page.getByRole('button', { name: tasks[1].title, exact: true });
      const box = (await other.boundingBox())!;
      await page.getByRole('button', { name: `Tags ${tasks[0].title}`, exact: true }).click();
      const popover = page.locator('[data-slot="popover-content"]');
      await expect(popover).toBeVisible();
      const point = { x: box.x + 2, y: box.y + box.height / 2 };
      const popup = (await popover.boundingBox())!;
      expect(
        point.x < popup.x ||
          point.x > popup.x + popup.width ||
          point.y < popup.y ||
          point.y > popup.y + popup.height
      ).toBe(true);
      if (width === 1512) await page.mouse.click(point.x, point.y);
      else await page.touchscreen.tap(point.x, point.y);
      await expect(popover).toHaveCount(0);
      await expect(page).toHaveURL(url);
      await chip.click();
      await expect(page.getByRole('menu')).toBeVisible();
      await page
        .getByRole('menu')
        .evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
      if (width === 1512) await page.mouse.click(point.x, point.y);
      else await page.touchscreen.tap(point.x, point.y);
      await expect(page.getByRole('menu')).toHaveCount(0);
      await expect(page).toHaveURL(url);
      await expect(page.getByRole('dialog', { name: 'Task details', exact: true })).toHaveCount(0);
      // Once dismissed, a fresh gesture must still open the intended task.
      await other.click();
      if (width === 1512) {
        await expect(page.getByRole('dialog', { name: 'Task details', exact: true })).toBeVisible();
        await page.keyboard.press('Escape');
      } else await expect(page).toHaveURL(`/tasks/${tasks[1].code}`);
      await page.goto(url);
      await expect(chip).toBeVisible();
      if (width === 390)
        await page.screenshot({ path: '/tmp/codex-delegate/pt-ux6-mobile-list.png' });
    }
    await page.setViewportSize({ width: 1512, height: 1000 });
    await expect(page.getByTestId('mobile-task-list')).toHaveCount(0);
    await expect(page.locator('.task-table')).toBeVisible();
    const otherTitle = page.getByRole('button', { name: tasks[1].title, exact: true });
    await expect(otherTitle).toBeVisible();
    const otherBox = (await otherTitle.boundingBox())!;
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Filters', exact: true })).toBeVisible();
    await page.mouse.click(otherBox.x + 2, otherBox.y + otherBox.height / 2);
    await expect(page.getByRole('dialog', { name: 'Filters', exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(url);
    await expect(page.getByRole('dialog', { name: 'Task details', exact: true })).toHaveCount(0);
    await page.goto(`/projects/${project.id}`);
    const heading = page.getByRole('heading', { level: 1 });
    await heading.click();
    await expect(page.getByRole('textbox', { name: 'Project name', exact: true })).toHaveCount(0);
    await page
      .locator('main')
      .getByRole('button', { name: `Project options ${project.name}`, exact: true })
      .click();
    await page.getByRole('menuitem', { name: 'Rename project', exact: true }).click();
    const projectInput = page.getByRole('textbox', { name: 'Project name', exact: true });
    await projectInput.fill('E2E UX6 Cancelled project');
    await projectInput.press('Escape');
    await expect(heading).toHaveText(project.name);
    await page
      .locator('[data-slot="sidebar-content"]')
      .getByRole('button', { name: `Project options ${project.name}`, exact: true })
      .click();
    await page.getByRole('menuitem', { name: 'Rename project', exact: true }).click();
    await expect(projectInput).toBeFocused();
    await projectInput.fill('E2E UX6 Renamed project');
    await projectInput.press('Enter');
    await expect
      .poll(
        async () =>
          ((await (await request.get(`/api/projects/${project.id}`)).json()) as Project).name
      )
      .toBe('E2E UX6 Renamed project');
    await page.reload();
    await expect(heading).toHaveText('E2E UX6 Renamed project');
    await page.goto(url);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Toggle sidebar', exact: true }).click();
    await page
      .getByRole('button', { name: 'Project options E2E UX6 Renamed project', exact: true })
      .click();
    await page.getByRole('menuitem', { name: 'Rename project', exact: true }).click();
    await expect(page).toHaveURL(`/projects/${project.code}`);
    await expect(projectInput).toBeFocused();
    await projectInput.fill('E2E UX6 Mobile cancelled');
    await projectInput.press('Escape');
    await expect(heading).toHaveText('E2E UX6 Renamed project');
  } finally {
    expect((await request.post(`/api/projects/${project.id}/archive`)).ok()).toBeTruthy();
  }
});
