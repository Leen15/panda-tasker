import { test, expect } from './ui';
import type { Project, TaskList, TaskDetail } from '../../frontend/src/lib/types';

test('deletes from row and detail only after confirmation', async ({ page, request }) => {
  const project = (await (
    await request.post('/api/projects', {
      data: { name: `E2E Task actions ${Date.now()}` },
    })
  ).json()) as Project;
  try {
    const list = (await (
      await request.post('/api/lists', {
        data: { projectId: project.id, name: 'E2E Actions' },
      })
    ).json()) as TaskList;
    const create = async (title: string) =>
      (await (
        await request.post('/api/tasks', {
          data: { listId: list.id, title },
        })
      ).json()) as TaskDetail;
    const row = await create('E2E Delete row');
    const detail = await create('E2E Delete detail');
    await page.goto(`/projects/${project.id}/lists/${list.id}`);
    await page.getByRole('button', { name: `Actions ${row.title}`, exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete task', exact: true }).click();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect((await request.get(`/api/tasks/${row.id}`)).ok()).toBeTruthy();
    await page.getByRole('button', { name: `Actions ${row.title}`, exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete task', exact: true }).click();
    await page.getByRole('button', { name: 'Delete task', exact: true }).click();
    await expect.poll(async () => (await request.get(`/api/tasks/${row.id}`)).status()).toBe(404);
    await page.goto(`/tasks/${detail.id}`);
    await page.getByRole('button', { name: `Actions ${detail.title}`, exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete task', exact: true }).click();
    await page.getByRole('button', { name: 'Delete task', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/lists/${list.id}`));
    expect((await request.get(`/api/tasks/${detail.id}`)).status()).toBe(404);
  } finally {
    await request.post(`/api/projects/${project.id}/archive`);
  }
});

test.describe('touch task menu', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('ignores scrolling from the menu trigger and still opens on tap', async ({
    page,
    request,
  }) => {
    const project = (await (
      await request.post('/api/projects', {
        data: { name: `E2E Touch menu ${Date.now()}` },
      })
    ).json()) as Project;
    try {
      const list = (await (
        await request.post('/api/lists', {
          data: { projectId: project.id, name: 'E2E Touch' },
        })
      ).json()) as TaskList;
      for (let i = 0; i < 15; i++)
        await request.post('/api/tasks', {
          data: { listId: list.id, title: `E2E Touch ${i}` },
        });
      await page.goto(`/projects/${project.id}/lists/${list.id}`);
      const trigger = page.getByRole('button', { name: 'Actions E2E Touch 0', exact: true });
      await trigger.scrollIntoViewIfNeeded();
      const box = (await trigger.boundingBox())!;
      const session = await page.context().newCDPSession(page);
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await expect(page.getByRole('menu')).toHaveCount(0);
      for (let i = 1; i <= 6; i++)
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ ...point, y: point.y - i * 15 }],
        });
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(page.getByRole('menu')).toHaveCount(0);
      await trigger.tap();
      await expect(page.getByRole('menuitem', { name: 'Delete task', exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
    } finally {
      await request.post(`/api/projects/${project.id}/archive`);
    }
  });
});
