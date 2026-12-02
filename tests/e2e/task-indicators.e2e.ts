import { test, expect } from './ui';
import type { Project, TaskList, TaskDetail } from '../../frontend/src/lib/types';

for (const isMobile of [false, true])
  test.describe(isMobile ? 'mobile indicators' : 'desktop indicators', () => {
    test.use({
      hasTouch: isMobile,
      viewport: isMobile ? { width: 390, height: 844 } : { width: 1512, height: 1100 },
    });
    test('shows description preview and persisted attachment count compactly', async ({
      page,
      request,
    }) => {
      const project = (await (
        await request.post('/api/projects', {
          data: { name: `E2E Indicators ${Date.now()}` },
        })
      ).json()) as Project;
      let taskId: string | undefined;
      try {
        const list = (await (
          await request.post('/api/lists', {
            data: { projectId: project.id, name: 'E2E Indicators' },
          })
        ).json()) as TaskList;
        const task = (await (
          await request.post('/api/tasks', {
            data: {
              listId: list.id,
              title: 'E2E Preview task',
              description: '<p>Preview &amp; details</p><script>alert("unsafe")</script>',
            },
          })
        ).json()) as TaskDetail;
        taskId = task.id;
        const empty = (await (
          await request.post('/api/tasks', {
            data: {
              listId: list.id,
              title: 'E2E Empty task',
              description: '<p><br></p>',
            },
          })
        ).json()) as TaskDetail;
        const attachment = await request.post(
          `/api/tasks/${task.id}/attachments?name=preview.txt&mimeType=text%2Fplain`,
          {
            headers: { 'Content-Type': 'application/octet-stream' },
            data: Buffer.from('Persisted attachment'),
          }
        );
        expect(attachment.ok()).toBeTruthy();
        await page.goto(`/projects/${project.id}/lists/${list.id}`);
        const row = page.locator(`[data-task-id="${task.id}"]`);
        const preview = row.getByRole('button', {
          name: `Description preview: ${task.title}`,
          exact: true,
        });
        await expect(row.getByLabel('Attachments: 1', { exact: true })).toBeVisible();
        await expect(
          page
            .locator(`[data-task-id="${empty.id}"]`)
            .getByRole('button', { name: /Description preview/ })
        ).toHaveCount(0);
        if (isMobile) {
          await preview.tap();
          await expect(page.locator('[data-slot="popover-content"]')).toHaveText(
            'Preview & details'
          );
        } else {
          await preview.hover();
          await expect(page.getByRole('tooltip')).toHaveText('Preview & details');
          await preview.click();
          await expect(page.locator('[data-slot="popover-content"]')).toHaveText(
            'Preview & details'
          );
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true
        );
        await page.keyboard.press('Escape');
        await page.reload();
        await expect(row.getByLabel('Attachments: 1', { exact: true })).toBeVisible();
      } finally {
        if (taskId) await request.delete(`/api/tasks/${taskId}`);
        await request.post(`/api/projects/${project.id}/archive`);
      }
    });
  });
