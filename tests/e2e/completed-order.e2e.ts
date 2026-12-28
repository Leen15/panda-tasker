import { test, expect } from './ui';
import type { TaskDetail, TaskList, Project } from '../../frontend/src/lib/types';

test('completed tasks go to the top of their group and cannot be reordered by dragging', async ({
  page,
  request,
}) => {
  const post = async <T>(path: string, data: unknown): Promise<T> => {
    const response = await request.post(`/api${path}`, { data });
    expect(response.ok(), await response.text()).toBeTruthy();
    return response.json() as Promise<T>;
  };
  const project = await post<Project>('/projects', { name: `E2E Completed ${Date.now()}` });
  try {
    const list = await post<TaskList>('/lists', { projectId: project.id, name: 'E2E Completed' });
    const [todo, done] = list.statuses;
    const create = (title: string) =>
      post<TaskDetail>('/tasks', { listId: list.id, title, statusId: todo.id });
    const a = await create('A');
    const b = await create('B');
    const c = await create('C');
    for (const task of [b, a])
      expect(
        (await request.patch(`/api/tasks/${task.id}`, { data: { statusId: done.id } })).ok()
      ).toBeTruthy();
    const row = (id: string) => page.locator(`tr[data-task-id="${id}"]`);
    const order = () =>
      page
        .locator('tr[data-task-id]')
        .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-task-id')));
    const drag = async (id: string, targetId: string) => {
      const handle = row(id).getByRole('button', { name: /^Drag / });
      await expect(handle).toBeEnabled();
      await handle.hover();
      const from = (await handle.boundingBox())!;
      const target = (await row(targetId).boundingBox())!;
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + from.width / 2 + 8, from.y + from.height / 2, { steps: 3 });
      await page.mouse.move(target.x + 160, target.y + target.height / 2, { steps: 15 });
      await page.mouse.up();
    };
    await page.goto(`/projects/${project.id}/lists/${list.id}`);
    await expect.poll(order).toEqual([c.id, a.id, b.id]);

    const moves: string[] = [];
    page.on('request', (sent) => {
      if (/\/(move|bulk)$/.test(sent.url())) moves.push(sent.url());
    });
    await drag(b.id, a.id);
    await expect(row(b.id).getByRole('button', { name: /^Drag / })).toBeEnabled();
    await expect.poll(order).toEqual([c.id, a.id, b.id]);
    expect(moves).toEqual([]);

    // Dropped on the last row, a newly completed task still goes to the top.
    await drag(c.id, b.id);
    await expect.poll(order).toEqual([c.id, a.id, b.id]);
    await expect
      .poll(async () => (await (await request.get(`/api/tasks/${c.id}`)).json()).statusId)
      .toBe(done.id);
    await page.reload();
    await expect.poll(order).toEqual([c.id, a.id, b.id]);
  } finally {
    expect((await request.post(`/api/projects/${project.id}/archive`)).ok()).toBeTruthy();
  }
});
