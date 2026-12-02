import { mkdir } from 'node:fs/promises';
import { test, expect } from './ui';
import type { Project, TaskDetail, TaskList } from '../../frontend/src/lib/types';

test('UX5: shared status chips persist desktop/mobile edits and sidebar uses the favicon', async ({
  page,
  request,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem('theme', 'dark');
    localStorage.setItem('panda-locale', 'en');
    localStorage.setItem('panda-pwa-dismissed', 'true');
  });
  const projectResponse = await request.post('/api/projects', {
    data: { name: `E2E UX5 ${Date.now()}` },
  });
  expect(projectResponse.ok()).toBeTruthy();
  const project = (await projectResponse.json()) as Project;
  try {
    const listResponse = await request.post('/api/lists', {
      data: { projectId: project.id, name: 'E2E UX5 Delivery' },
    });
    expect(listResponse.ok()).toBeTruthy();
    const list = (await listResponse.json()) as TaskList;
    const taskResponse = await request.post('/api/tasks', {
      data: { listId: list.id, title: 'E2E Review delivery' },
    });
    expect(taskResponse.ok()).toBeTruthy();
    const task = (await taskResponse.json()) as TaskDetail;
    const initial = list.statuses.find((status) => status.id === task.statusId)!;
    const done = list.statuses.find((status) => status.category === 'completed')!;
    const persistedStatus = async () =>
      ((await (await request.get(`/api/tasks/${task.id}`)).json()) as TaskDetail).statusId;
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`/projects/${project.id}/lists/${list.id}`);
    const row = page.locator(`[data-task-id="${task.id}"]`);
    const chip = row.getByTestId('task-status-chip');
    await expect(chip).toHaveText(initial.name);
    await expect(row.getByRole('combobox', { name: `Status ${task.title}` })).toHaveCount(0);
    await expect(chip.locator('svg')).toHaveCount(0);
    await expect(chip).toHaveCSS('text-transform', 'uppercase');
    await expect(chip).toHaveCSS('font-size', '11px');
    const colors = await chip.evaluate((element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, text: style.color };
    });
    expect(colors.background).not.toBe('rgba(0, 0, 0, 0)');
    expect(colors.background).not.toBe(colors.text);
    await chip.hover();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await mkdir('/tmp/codex-delegate', { recursive: true });
    await page.screenshot({ path: '/tmp/codex-delegate/pt-ux5-list.png' });
    const header = page.locator('[data-slot="sidebar-header"]');
    const logo = header.locator('img');
    await expect(logo).toHaveAttribute(
      'src',
      await page.locator('link[rel="icon"]').getAttribute('href')
    );
    expect(
      await logo.evaluate(
        (element: HTMLImageElement) => element.complete && element.naturalWidth > 0
      )
    ).toBe(true);
    await header.screenshot({ path: '/tmp/codex-delegate/pt-ux5-sidebar.png' });
    await row.getByRole('button', { name: task.title, exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Task details', exact: true });
    const modalColors = await modal.getByTestId('task-status-chip').evaluate((element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, text: style.color };
    });
    expect(modalColors).toEqual(colors);
    await page.keyboard.press('Escape');
    await chip.click();
    await page.getByRole('menuitem', { name: done.name, exact: true }).click();
    await expect(chip).toHaveText(done.name);
    await expect.poll(persistedStatus).toBe(done.id);
    await page.reload();
    await expect(chip).toHaveText(done.name);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('mobile-task-list')).toBeVisible();
    await expect(chip).toHaveText(done.name);
    await chip.click();
    await page.getByRole('menuitem', { name: initial.name, exact: true }).click();
    await expect.poll(persistedStatus).toBe(initial.id);
    await expect(page).not.toHaveURL(/\/tasks\//);
    await page.reload();
    await expect(chip).toHaveText(initial.name);
    await expect(chip).toHaveCSS('background-color', colors.background);
    await page.screenshot({ path: '/tmp/codex-delegate/pt-ux5-mobile.png' });
  } finally {
    expect((await request.post(`/api/projects/${project.id}/archive`)).ok()).toBeTruthy();
  }
});
