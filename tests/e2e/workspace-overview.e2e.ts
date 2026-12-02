import { test, expect } from './ui';
import type { Project, TaskList } from '../../frontend/src/lib/types';

test('shows real project progress, list links and personal tasks on desktop and mobile dark mode', async ({
  page,
  request,
}) => {
  const projects: Project[] = [];
  try {
    for (const [index, color] of ['blue', 'teal', 'amber'].entries()) {
      const p: Project = await (
        await request.post('/api/projects', {
          data: {
            name: `E2E Overview ${index + 1}`,
            color,
            description: 'A shared space for the next steps and the work in progress.',
          },
        })
      ).json();
      projects.push(p);
      const l: TaskList = await (
        await request.post('/api/lists', { data: { projectId: p.id, name: 'Delivery' } })
      ).json();
      await request.post('/api/tasks', {
        data: { listId: l.id, title: `E2E Review milestone ${index}`, dueDate: '2000-01-01' },
      });
      await request.post('/api/tasks', {
        data: { listId: l.id, title: `E2E Plan next iteration ${index}` },
      });
      await request.post('/api/tasks', {
        data: { listId: l.id, title: 'Completed work', statusId: l.statuses[1].id },
      });
    }
    await page.goto('/');
    const card = page.locator(`article[data-project-id="${projects[0].id}"]`);
    await expect(card.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '33');
    await expect(card.getByRole('link', { name: 'Delivery', exact: true })).toBeVisible();
    const mine = page.getByRole('region', { name: 'My open tasks', exact: true });
    const task = mine.getByRole('link').filter({ hasText: 'E2E Review milestone 0' });
    await expect(task).toContainText('Overdue');
    const link = await task.getAttribute('href');
    const newProject = page.getByRole('button', { name: 'New project', exact: true });
    const reorder = page.getByRole('button', { name: 'Reorder projects', exact: true });
    await expect(newProject.locator('span')).toBeVisible();
    await expect(reorder.locator('span')).toBeVisible();
    await page.screenshot({ path: '/tmp/panda-home-desktop.png', fullPage: true });
    await task.click();
    await expect(page).toHaveURL(new RegExp(`${link}$`));
    await page.goto('/');
    await card.getByRole('link', { name: 'Delivery', exact: true }).click();
    await expect(page).toHaveURL(/\/lists\//);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    await expect(card).toBeVisible();
    for (const action of [newProject, reorder]) {
      await expect(action).toBeVisible();
      await expect(action.locator('span')).toBeHidden();
      const bounds = await action.boundingBox();
      expect(bounds?.width).toBe(bounds?.height);
      await action.focus();
      await expect(page.getByRole('tooltip')).toHaveText(
        (await action.getAttribute('aria-label')) ?? ''
      );
      await action.blur();
    }
    await reorder.click();
    await expect(page.getByRole('dialog', { name: 'Reorder projects', exact: true })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
    await newProject.click();
    await expect(page.getByRole('dialog', { name: 'Create project', exact: true })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
    await page.screenshot({ path: '/tmp/panda-home-mobile.png', fullPage: true });
    await page.setViewportSize({ width: 1512, height: 1100 });
    const archived = page.locator(`article[data-project-id="${projects[2].id}"]`);
    await expect(archived).toBeVisible();
    await page
      .getByRole('button', { name: `Project options ${projects[2].name}`, exact: true })
      .click();
    await page.getByRole('menuitem', { name: 'Archive project', exact: true }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Archive', exact: true })
      .click();
    await expect(archived).toHaveCount(0);
  } finally {
    for (const project of projects) await request.post(`/api/projects/${project.id}/archive`);
  }
});
