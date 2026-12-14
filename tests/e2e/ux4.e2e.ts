import { mkdir } from 'node:fs/promises';
import type { APIRequestContext } from '@playwright/test';
import { test, expect, addTaskInput, editDescription } from './ui';
import type { CustomField, Project, TaskDetail, TaskList } from '../../frontend/src/lib/types';

async function post<T>(request: APIRequestContext, path: string, data: unknown): Promise<T> {
  const response = await request.post(`/api${path}`, { data });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json() as Promise<T>;
}

test.beforeAll(async ({ request }) => {
  const projects = (await (await request.get('/api/projects')).json()) as Project[];
  for (const project of projects.filter((item) => item.name.startsWith('E2E ')))
    expect((await request.post(`/api/projects/${project.id}/archive`)).ok()).toBeTruthy();
});

test('UX4: compact creation, optimistic status and undo, full-width grid, grouping and task workspace', async ({
  page,
  request,
  context,
}) => {
  test.setTimeout(180_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    localStorage.setItem('theme', 'dark');
    localStorage.setItem('panda-locale', 'en');
    localStorage.setItem('panda-pwa-dismissed', 'true');
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const project = await post<Project>(request, '/projects', {
    name: `E2E UX4 Product delivery ${Date.now()}`,
  });
  try {
    let list = await post<TaskList>(request, '/lists', {
      projectId: project.id,
      name: 'E2E Delivery',
    });
    const hours = await post<CustomField>(request, `/projects/${project.id}/fields`, {
      name: 'E2E Executed hours',
      key: 'ux4_hours',
      type: 'number',
      visibleInListId: list.id,
    });
    const cost = await post<CustomField>(request, `/projects/${project.id}/fields`, {
      name: 'E2E Hours cost',
      key: 'ux4_cost',
      type: 'formula',
      formula: '{ux4_hours} * 40',
      config: { currency: 'EUR', precision: 2 },
      visibleInListId: list.id,
    });
    await post(request, `/projects/${project.id}/fields`, {
      name: 'E2E Notes',
      type: 'text',
      visibleInListId: list.id,
    });
    await post(request, `/lists/${list.id}/statuses`, {
      name: 'E2E In progress',
      color: 'orange',
      category: 'active',
    });
    list = (await (await request.get(`/api/lists/${list.id}`)).json()) as TaskList;
    for (const column of list.columns) {
      expect(
        (
          await request.patch(`/api/lists/${list.id}/columns/${column.id}`, {
            data: {
              width: column.builtin === 'title' ? 210 : 110,
              ...(column.fieldId
                ? {
                    aggregation:
                      column.fieldId === hours.id || column.fieldId === cost.id ? 'sum' : 'none',
                  }
                : {}),
            },
          })
        ).ok()
      ).toBeTruthy();
    }
    const task = await post<TaskDetail>(request, '/tasks', {
      listId: list.id,
      title: 'E2E Review customer delivery',
      description: '<p>Review the <strong>delivery plan</strong> and confirm the release.</p>',
      values: { [hours.id]: '8' },
    });
    const doneStatus = list.statuses.find((status) => status.category === 'completed')!;
    const initialStatus = list.statuses.find((status) => status.category === 'active')!;
    const inProgress = list.statuses.filter((status) => status.category === 'active')[1];
    const completed = await post<TaskDetail>(request, '/tasks', {
      listId: list.id,
      title: 'E2E Completed review',
      statusId: doneStatus.id,
    });
    const url = `/projects/${project.id}/lists/${list.id}`;
    const persistedStatus = async (id = task.id) =>
      ((await (await request.get(`/api/tasks/${id}`)).json()) as TaskDetail).statusId;
    const row = page.locator(`[data-task-id="${task.id}"]`);
    await page.goto(url);
    await expect(page.locator('.task-row')).toHaveCount(2);
    await expect(page.locator('.task-table input')).toHaveCount(0);
    const add = await addTaskInput(page, initialStatus.name);
    await add.press('Escape');
    await expect(add).toHaveCount(0);
    await (await addTaskInput(page, initialStatus.name)).press('Tab');
    await expect(add).toHaveCount(0);
    await (await addTaskInput(page, initialStatus.name)).fill('E2E Compact creation');
    await add.press('Enter');
    await expect(
      page.getByRole('button', { name: 'E2E Compact creation', exact: true })
    ).toBeVisible();
    await expect(add).toHaveCount(0);
    await page.getByRole('button', { name: `Group ${inProgress.name}`, exact: true }).click();
    await expect(
      page.getByRole('button', { name: `Add task in ${inProgress.name}`, exact: true })
    ).toHaveCount(0);
    await page.getByRole('button', { name: `Group ${inProgress.name}`, exact: true }).click();

    // The UI changes before the delayed server acknowledgement, then supports undo.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(`**/api/tasks/${task.id}`, async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      await gate;
      await route.continue();
    });
    await row.getByRole('button', { name: 'Mark as done', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(row.getByRole('button', { name: 'Mark as not done', exact: true })).toBeVisible();
    expect(await persistedStatus()).toBe(initialStatus.id);
    release();
    await expect.poll(persistedStatus).toBe(doneStatus.id);
    await page.unroute(`**/api/tasks/${task.id}`);
    await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
    await expect.poll(persistedStatus).toBe(initialStatus.id);
    await expect(row.locator('.lucide-circle-dashed')).toHaveCount(1);
    expect(
      (await request.patch(`/api/tasks/${task.id}`, { data: { statusId: inProgress.id } })).ok()
    ).toBeTruthy();
    await page.reload();
    await expect(row.locator('.lucide-circle')).toHaveCount(1);
    await row.getByRole('button', { name: 'Mark as done', exact: true }).click();
    await expect.poll(persistedStatus).toBe(doneStatus.id);
    await page.reload();
    await row.getByRole('button', { name: 'Mark as not done', exact: true }).click();
    await expect.poll(persistedStatus).toBe(inProgress.id);
    await page
      .locator(`[data-task-id="${completed.id}"]`)
      .getByRole('button', { name: 'Mark as not done', exact: true })
      .click();
    await expect.poll(() => persistedStatus(completed.id)).toBe(initialStatus.id);
    await page
      .locator(`[data-task-id="${completed.id}"]`)
      .getByRole('button', { name: 'Mark as done', exact: true })
      .click();
    await expect.poll(() => persistedStatus(completed.id)).toBe(doneStatus.id);

    await page.route(`**/api/tasks/${task.id}`, async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      await route.fulfill({
        status: 503,
        json: { errorCode: 'E2E_FAILURE', message: 'E2E status save failed' },
      });
    });
    await row.getByRole('button', { name: 'Mark as done', exact: true }).click();
    await expect(page.getByText('E2E_FAILURE', { exact: true })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Mark as done', exact: true })).toBeEnabled();
    expect(await persistedStatus()).toBe(inProgress.id);
    await page.unroute(`**/api/tasks/${task.id}`);

    const table = page.locator('.task-table');
    await expect
      .poll(() =>
        table.evaluate((element) =>
          Math.abs(
            element.getBoundingClientRect().width -
              element.parentElement!.parentElement!.clientWidth
          )
        )
      )
      .toBeLessThanOrEqual(2);
    const fieldHeader = page.getByRole('columnheader', { name: hours.name, exact: true });
    const cellIndex = await fieldHeader.evaluate(
      (element) => (element as HTMLTableCellElement).cellIndex
    );
    const left = (await fieldHeader.boundingBox())!.x;
    for (const cell of [
      row.locator('td').nth(cellIndex),
      page.getByTestId('group-totals').first().locator('td').nth(cellIndex),
      page.getByTestId('list-totals').locator('td').nth(cellIndex),
    ])
      expect(Math.abs((await cell.boundingBox())!.x - left)).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 2560, height: 1000 });
    await expect
      .poll(() =>
        table.evaluate((element) =>
          Math.abs(
            element.getBoundingClientRect().width -
              element.parentElement!.parentElement!.clientWidth
          )
        )
      )
      .toBeLessThanOrEqual(2);
    await page.setViewportSize({ width: 1440, height: 1000 });
    // Overflow belongs to the table box when explicit widths exceed its width.
    const titleColumn = list.columns.find((column) => column.builtin === 'title')!;
    expect(
      (
        await request.patch(`/api/lists/${list.id}/columns/${titleColumn.id}`, {
          data: { width: 1200 },
        })
      ).ok()
    ).toBeTruthy();
    await page.reload();
    await expect
      .poll(() =>
        table.evaluate(
          (element) =>
            element.parentElement!.parentElement!.scrollWidth >
            element.parentElement!.parentElement!.clientWidth
        )
      )
      .toBeTruthy();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    ).toBeTruthy();
    expect(
      (
        await request.patch(`/api/lists/${list.id}/columns/${titleColumn.id}`, {
          data: { width: 210 },
        })
      ).ok()
    ).toBeTruthy();
    await page.reload();
    await page.getByRole('button', { name: 'Group by', exact: true }).click();
    await page.getByRole('menuitem', { name: 'None', exact: true }).click();
    await expect
      .poll(
        async () =>
          ((await (await request.get(`/api/lists/${list.id}`)).json()) as TaskList).viewConfig
            .groupByStatus
      )
      .toBe(false);
    await page.goto(url);
    await expect(page.getByTestId('flat-task-body')).toBeVisible();
    await page.getByRole('button', { name: 'Group by', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Status', exact: true }).click();
    await expect
      .poll(
        async () =>
          ((await (await request.get(`/api/lists/${list.id}`)).json()) as TaskList).viewConfig
            .groupByStatus
      )
      .toBe(true);
    await page.goto(url);
    await mkdir('/tmp/codex-delegate', { recursive: true });
    await expect(row).toBeVisible();
    await page.screenshot({ path: '/tmp/codex-delegate/pt-ux4-list.png' });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('mobile-task-list')).toBeVisible();
    await row.getByRole('button', { name: 'Mark as done', exact: true }).click();
    await expect.poll(persistedStatus).toBe(doneStatus.id);
    await row.getByRole('button', { name: 'Mark as not done', exact: true }).click();
    await expect.poll(persistedStatus).toBe(inProgress.id);
    const mobileAdd = await addTaskInput(page, inProgress.name);
    expect((await mobileAdd.boundingBox())!.height).toBeLessThanOrEqual(32);
    await mobileAdd.fill('E2E Mobile compact creation');
    await mobileAdd.press('Enter');
    await expect(
      page.getByRole('button', { name: 'E2E Mobile compact creation', exact: true })
    ).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('mobile-task-list').locator('li')).toHaveCount(4);
    await page.screenshot({ path: '/tmp/codex-delegate/pt-ux4-mobile-list.png' });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('button', { name: task.title, exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Task details', exact: true });
    await expect(modal.getByTestId('task-status-chip')).toHaveText(inProgress.name);
    await expect(
      modal.getByRole('combobox', { name: `Status ${task.title}`, exact: true })
    ).toHaveCount(0);
    await modal.getByTestId('task-status-chip').click();
    await page.getByRole('menuitem', { name: initialStatus.name, exact: true }).click();
    await expect.poll(persistedStatus).toBe(initialStatus.id);
    await modal.getByRole('button', { name: 'Copy link', exact: true }).click();
    await expect(page.getByText('Link copied', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      `http://127.0.0.1:${process.env.PT_E2E_PORT ?? '4300'}/tasks/${task.code}`
    );
    expect(
      (await modal.getByRole('button', { name: 'Duplicate task', exact: true }).boundingBox())!
        .width
    ).toBeLessThanOrEqual(36);
    await expect(
      modal.getByRole('button', { name: `Assignees ${task.title}`, exact: true })
    ).toContainText('Local user');
    await expect(modal.getByRole('toolbar')).toHaveCount(0);
    const editor = await editDescription(modal);
    await editor.fill('E2E Description saved on Escape');
    await editor.press('Escape');
    await expect(
      modal.getByRole('button', { name: 'Task description', exact: true })
    ).toContainText('E2E Description saved on Escape');
    await expect(modal).toBeVisible();
    await expect(modal.getByRole('button', { name: 'E2E Notes', exact: true })).toHaveCount(0);
    await modal.getByRole('button', { name: 'Show 1 empty field', exact: true }).click();
    await expect(modal.getByRole('button', { name: 'E2E Notes', exact: true })).toBeVisible();
    const fieldValues = modal.getByRole('region', { name: 'Fields', exact: true }).locator('.grid');
    const fontSizes = await fieldValues.evaluateAll((elements) =>
      elements.slice(0, 2).map((element) => getComputedStyle(element.lastElementChild!).fontSize)
    );
    expect(fontSizes).toEqual(['12px', '12px']);
    await modal.getByRole('textbox', { name: 'Write a comment', exact: true }).focus();
    await expect(modal.getByRole('toolbar', { name: 'Formatting New comment' })).toBeVisible();
    await expect(modal.getByRole('textbox', { name: 'New comment', exact: true })).toBeFocused();
    await modal.getByRole('button', { name: 'Task title', exact: true }).focus();
    await expect(
      modal.getByRole('textbox', { name: 'Write a comment', exact: true })
    ).toBeVisible();
    await modal.getByRole('textbox', { name: 'Write a comment', exact: true }).focus();
    await modal
      .getByRole('textbox', { name: 'New comment', exact: true })
      .fill('E2E Confirm the final delivery with the team.');
    await modal.getByRole('button', { name: 'Send comment', exact: true }).click();
    await expect(modal.locator('[data-comment-id]')).toContainText('E2E Confirm');
    await expect(modal.getByTestId('timeline-day')).toHaveCount(1);
    // A genuine image upload exercises the protected inline endpoint and lazy thumbnail.
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 960;
      canvas.height = 540;
      const drawing = canvas.getContext('2d')!;
      const gradient = drawing.createLinearGradient(0, 0, 960, 540);
      gradient.addColorStop(0, '#25244c');
      gradient.addColorStop(1, '#0e7772');
      drawing.fillStyle = gradient;
      drawing.fillRect(0, 0, 960, 540);
      drawing.fillStyle = '#bcb4ff';
      drawing.beginPath();
      drawing.arc(760, 180, 110, 0, Math.PI * 2);
      drawing.fill();
      drawing.fillStyle = '#ffffff';
      drawing.font = 'bold 56px sans-serif';
      drawing.fillText('Delivery overview', 64, 310);
      drawing.font = '26px sans-serif';
      drawing.fillText('E2E Project attachment · UX revision 4', 64, 366);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await modal.getByLabel('Upload attachments', { exact: true }).setInputFiles({
      name: 'E2E delivery-overview.png',
      mimeType: 'image/png',
      buffer: Buffer.from(png, 'base64'),
    });
    const thumbnail = modal.getByRole('img', { name: 'E2E delivery-overview.png', exact: true });
    await expect(thumbnail).toBeVisible();
    await expect
      .poll(() => thumbnail.evaluate((image) => (image as HTMLImageElement).naturalWidth))
      .toBe(960);
    await expect(thumbnail).toHaveAttribute('loading', 'lazy');
    await page.reload();
    await expect(
      modal.getByRole('button', { name: 'Task description', exact: true })
    ).toContainText('E2E Description saved on Escape');
    await expect(modal.getByRole('toolbar')).toHaveCount(0);
    await modal
      .getByRole('button', { name: 'Preview E2E delivery-overview.png', exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: '/tmp/codex-delegate/pt-ux4-task-modal.png' });
    await modal
      .getByRole('button', { name: 'Preview E2E delivery-overview.png', exact: true })
      .click();
    const lightbox = page.getByRole('dialog', { name: 'E2E delivery-overview.png', exact: true });
    await expect(
      lightbox.getByRole('img', { name: 'E2E delivery-overview.png', exact: true })
    ).toBeVisible();
    await page.screenshot({ path: '/tmp/codex-delegate/pt-ux4-attachment-preview.png' });
    await page.keyboard.press('Escape');
    await expect(lightbox).toHaveCount(0);
    await expect(modal).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    expect((await request.post(`/api/projects/${project.id}/archive`)).ok()).toBeTruthy();
    const active = (await (await request.get('/api/projects')).json()) as Project[];
    expect(active.filter((item) => item.name.startsWith('E2E '))).toHaveLength(0);
    console.log('UX4 active_e2e_projects = 0');
  }
});
