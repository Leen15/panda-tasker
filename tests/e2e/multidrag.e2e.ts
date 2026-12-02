import { test, expect } from './ui';
import type { TaskDetail, TaskList, Project, TaskQueryResult } from '../../frontend/src/lib/types';

test('multi-drag persists visible order across groups; an unselected row still moves alone; errors roll back', async ({
  page,
  request,
}) => {
  const post = async <T>(path: string, data: unknown): Promise<T> => {
    const response = await request.post(`/api${path}`, { data });
    expect(response.ok(), await response.text()).toBeTruthy();
    return response.json() as Promise<T>;
  };
  const project = await post<Project>('/projects', { name: `E2E Multidrag ${Date.now()}` });
  try {
    const list = await post<TaskList>('/lists', { projectId: project.id, name: 'E2E Multidrag' });
    const tasks: TaskDetail[] = [];
    for (const title of ['A', 'B', 'C', 'D', 'E'])
      tasks.push(
        await post<TaskDetail>('/tasks', { listId: list.id, title, statusId: list.statuses[0].id })
      );
    const [a, b, c, d, e] = tasks;
    const row = (id: string) => page.locator(`tr[data-task-id="${id}"]`);
    const order = () =>
      page
        .locator('tr[data-task-id]')
        .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-task-id')));
    const query = () => post<TaskQueryResult>(`/lists/${list.id}/tasks/query`, {});
    const startDrag = async (id: string, targetId: string) => {
      const handle = row(id).getByRole('button', { name: /^Drag / });
      await expect(handle).toBeEnabled();
      await handle.hover();
      const from = (await handle.boundingBox())!;
      const target = (await row(targetId).boundingBox())!;
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + from.width / 2 + 8, from.y + from.height / 2, { steps: 3 });
      await page.mouse.move(target.x + 160, target.y + target.height / 2, { steps: 15 });
    };
    const finish = async (path: string) => {
      const response = page.waitForResponse(
        (response) => response.url().endsWith(path) && response.request().method() === 'POST'
      );
      await page.mouse.up();
      return response;
    };
    await page.goto(`/projects/${project.id}/lists/${list.id}`);
    // Select in reverse order: payload must follow visible order, not click order.
    await row(c.id).getByRole('checkbox').first().click();
    await row(a.id).getByRole('checkbox').first().click();
    await startDrag(a.id, d.id);
    await expect(page.getByRole('status').filter({ hasText: 'Moving 2 tasks' })).toBeVisible();
    const moved = await finish('/api/tasks/bulk');
    expect(moved.ok()).toBeTruthy();
    expect(moved.request().postDataJSON().taskIds).toEqual([a.id, c.id]);
    const expected = [b.id, d.id, a.id, c.id, e.id];
    await expect.poll(order).toEqual(expected);
    expect((await query()).tasks.map((task) => task.id)).toEqual(expected);
    // The selection remains active; B must use the single move endpoint.
    await startDrag(b.id, e.id);
    await expect(page.getByRole('status').filter({ hasText: 'Moving 1 task' })).toBeVisible();
    expect((await finish(`/api/tasks/${b.id}/move`)).ok()).toBeTruthy();
    const singleOrder = [d.id, a.id, c.id, e.id, b.id];
    await expect.poll(order).toEqual(singleOrder);
    await page.reload();
    await expect.poll(order).toEqual(singleOrder);
    await row(c.id).getByRole('checkbox').first().click();
    await row(a.id).getByRole('checkbox').first().click();
    await page.route('**/api/tasks/bulk', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Rejected move' }),
      })
    );
    await startDrag(a.id, b.id);
    expect((await finish('/api/tasks/bulk')).status()).toBe(500);
    await expect.poll(order).toEqual(singleOrder);
    await page.unroute('**/api/tasks/bulk');
    // Drop on the other status header, preserving A/C order.
    const header = page.locator(`[data-status-id="${list.statuses[1].id}"]`);
    const handle = row(a.id).getByRole('button', { name: /^Drag / });
    await handle.hover();
    const from = (await handle.boundingBox())!;
    const to = (await header.first().boundingBox())!;
    await page.mouse.move(from.x + 8, from.y + 8);
    await page.mouse.down();
    await page.mouse.move(to.x + 150, to.y + 15, { steps: 20 });
    expect((await finish('/api/tasks/bulk')).ok()).toBeTruthy();
    await expect
      .poll(async () =>
        (await query()).tasks
          .filter((task) => task.statusId === list.statuses[1].id)
          .map((task) => task.id)
      )
      .toEqual([a.id, c.id]);
    await page.reload();
    await expect.poll(order).toEqual([d.id, e.id, b.id, a.id, c.id]);
  } finally {
    expect((await request.post(`/api/projects/${project.id}/archive`)).ok()).toBeTruthy();
  }
});
