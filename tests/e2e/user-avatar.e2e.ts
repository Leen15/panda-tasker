import { test, expect } from './ui';
import type { Project, TaskList, TaskDetail, UserContext } from '../../frontend/src/lib/types';
import type { Locator } from '@playwright/test';

async function avatarStyle(avatar: Locator) {
  await expect(avatar).toBeVisible();
  return avatar.evaluate((element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, color: style.color, initials: element.textContent };
  });
}

test('user avatar colours agree across views, themes, mobile and reloads', async ({
  page,
  request,
}) => {
  const user = (await (await request.get('/api/context')).json()) as UserContext;
  const response = await request.post('/api/projects', {
    data: { name: `E2E Avatar colours ${Date.now()}` },
  });
  expect(response.ok()).toBeTruthy();
  const project = (await response.json()) as Project;
  const selector = `[data-avatar-user-id="${user.userId}"]`;
  try {
    const list = (await (
      await request.post('/api/lists', {
        data: { projectId: project.id, name: 'E2E Avatar colours' },
      })
    ).json()) as TaskList;
    const task = (await (
      await request.post('/api/tasks', {
        data: { listId: list.id, title: 'E2E Avatar task', assigneeIds: [user.userId] },
      })
    ).json()) as TaskDetail;
    const url = `/projects/${project.id}/lists/${list.id}`;
    await page.goto('/admin/users');
    const expected = await avatarStyle(page.locator(`[data-user-id="${user.userId}"] ${selector}`));
    expect(expected.initials?.trim()).not.toBe('');
    await expect(
      page.getByRole('button', { name: 'User menu', exact: true }).locator(selector)
    ).toHaveCSS('background-color', expected.background);
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => localStorage.setItem('theme', value), theme);
      await page.goto(url);
      await page.reload();
      await expect(page.locator('html')).toHaveClass(new RegExp(theme));
      const mine = page.getByRole('button', { name: 'Me', exact: true });
      await expect.poll(() => avatarStyle(mine.locator(selector))).toEqual(expected);
      await page.getByRole('button', { name: 'Assignees', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Assignees', exact: true });
      await expect.poll(() => avatarStyle(panel.locator(selector))).toEqual(expected);
      await panel.getByRole('button', { name: 'Close', exact: true }).click();
      for (const width of [1512, 390]) {
        await page.setViewportSize({ width, height: 1100 });
        const row = page.locator(`[data-task-id="${task.id}"]`);
        const assignees = row.getByRole('button', { name: `Assignees ${task.title}`, exact: true });
        await expect.poll(() => avatarStyle(assignees.locator(selector))).toEqual(expected);
        await assignees.click();
        const picker = page.locator('[data-slot="popover-content"]');
        await expect.poll(() => avatarStyle(picker.locator(selector))).toEqual(expected);
        await page.keyboard.press('Escape');
      }
      await page.setViewportSize({ width: 1512, height: 1100 });
      await page.goto(`/tasks/${task.id}`);
      await expect
        .poll(() => avatarStyle(page.locator('main').locator(selector)))
        .toEqual(expected);
      await page.goto('/admin/users');
      expect(
        await avatarStyle(page.locator(`[data-user-id="${user.userId}"] ${selector}`))
      ).toEqual(expected);
    }
  } finally {
    expect((await request.post(`/api/projects/${project.id}/archive`)).ok()).toBeTruthy();
  }
});
