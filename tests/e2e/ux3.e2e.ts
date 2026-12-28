import { mkdir } from 'node:fs/promises';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, control, accountItem } from './ui';
import type {
  Project,
  TaskList,
  TaskDetail,
  CustomField,
  Tag,
  TaskQueryResult,
} from '../../frontend/src/lib/types';

async function post<T>(request: APIRequestContext, path: string, data: unknown): Promise<T> {
  const response = await request.post(`/api${path}`, { data });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json() as Promise<T>;
}
async function groupBy(page: Page, grouped: boolean) {
  await control(page, 'Customize view');
  await page
    .getByRole('dialog', { name: 'Customize view', exact: true })
    .getByRole('button', { name: 'Group by', exact: true })
    .click();
  await page.getByRole('radio', { name: grouped ? 'Status' : 'None', exact: true }).click();
}

test('UX3: live and persisted sizing, flat ordering, compact menus and responsive rows', async ({
  page,
  request,
}) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const project = await post<Project>(request, '/projects', {
    name: `E2E UX3 Product delivery ${Date.now()}`,
  });
  try {
    let list = await post<TaskList>(request, '/lists', {
      projectId: project.id,
      name: 'E2E Delivery',
    });
    const fields: CustomField[] = [];
    for (const name of ['Executed Hours', 'Hourly Rate', 'Hours Cost']) {
      fields.push(
        await post<CustomField>(request, `/projects/${project.id}/fields`, {
          name: `E2E ${name}`,
          type: 'number',
          config: { precision: 2 },
          visibleInListId: list.id,
        })
      );
    }
    list = (await (await request.get(`/api/lists/${list.id}`)).json()) as TaskList;
    for (const column of list.columns.filter((column) => column.fieldId))
      expect(
        (
          await request.patch(`/api/lists/${list.id}/columns/${column.id}`, {
            data: { aggregation: 'sum' },
          })
        ).ok()
      ).toBeTruthy();
    const tag = await post<Tag>(request, `/projects/${project.id}/tags`, {
      name: 'E2E Backend',
      color: 'violet',
    });
    const tasks: TaskDetail[] = [];
    for (const [index, title] of [
      'Review the customer import and validate delivery milestones',
      'Prepare monthly cost report',
      'Update project permissions',
    ].entries()) {
      tasks.push(
        await post<TaskDetail>(request, '/tasks', {
          listId: list.id,
          title: `E2E ${title}`,
          statusId: list.statuses[index === 1 ? 1 : 0].id,
          tagIds: [tag.id],
          dueDate: '2026-01-12',
          values: Object.fromEntries(
            fields.map((field, i) => [field.id, String((index + 1) * (i + 1))])
          ),
        })
      );
    }
    await page.addInitScript(() => {
      localStorage.setItem('theme', 'dark');
      localStorage.setItem('panda-locale', 'en');
      localStorage.setItem('panda-pwa-dismissed', 'true');
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    const url = `/projects/${project.id}/lists/${list.id}`;
    await page.goto(url);
    await expect(page.locator('.task-row')).toHaveCount(3);
    await mkdir('/tmp/codex-delegate', { recursive: true });
    const shot = (name: string) =>
      page.screenshot({ path: `/tmp/codex-delegate/pt-ux3-${name}.png` });
    await control(page, 'Search');
    const search = page.getByRole('textbox', { name: `Search in ${list.name}`, exact: true });
    await page
      .locator('main')
      .last()
      .click({ position: { x: 2, y: 2 } });
    await expect(search).toHaveCount(0);
    await control(page, 'Search');
    await search.fill('Review');
    await page
      .locator('main')
      .last()
      .click({ position: { x: 2, y: 2 } });
    await expect(search).toBeVisible();
    await expect(page.locator('.task-row')).toHaveCount(1);
    await search.fill('');
    await search.press('Tab');
    await expect(search).toHaveCount(0);
    await expect(page.locator('.task-row')).toHaveCount(3);
    await expect(page.getByText('All changes saved', { exact: true })).toHaveCount(0);

    const label = fields[0].name;
    const header = page.getByRole('columnheader', { name: label, exact: true });
    const handle = header.getByRole('separator');
    const starting = (await header.boundingBox())!;
    const point = (await handle.boundingBox())!;
    await handle.hover();
    await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2);
    await page.mouse.down();
    await page.mouse.move(point.x + point.width / 2 + 83, point.y + point.height / 2, {
      steps: 10,
    });
    await expect(handle).toHaveAttribute('data-resizing', 'true');
    await expect(page.getByTestId('column-resize-guide')).toBeVisible();
    await expect
      .poll(async () => Math.abs((await header.boundingBox())!.width - starting.width - 83))
      .toBeLessThanOrEqual(2);
    const released = (await header.boundingBox())!.width;
    const resizeSaved = page.waitForResponse(
      (response) => response.url().includes('/columns/') && response.request().method() === 'PATCH'
    );
    await page.mouse.up();
    expect((await resizeSaved).ok()).toBeTruthy();
    expect(Math.abs((await header.boundingBox())!.width - released)).toBeLessThanOrEqual(2);
    await page.reload();
    await expect
      .poll(async () => Math.abs((await header.boundingBox())!.width - released))
      .toBeLessThanOrEqual(2);
    const persisted = (await (await request.get(`/api/lists/${list.id}`)).json()) as TaskList;
    expect(
      Math.abs(
        persisted.columns.find((column) => column.fieldId === fields[0].id)!.width! - released
      )
    ).toBeLessThanOrEqual(2);
    // User-shrunk headers retain their full accessible label and tooltip; double-click fits again.
    await handle.focus();
    for (let i = 0; i < 8; i++) await handle.press('ArrowLeft');
    await header.getByRole('button', { name: `Sort ${label}`, exact: true }).hover();
    await expect(page.getByRole('tooltip', { name: label, exact: true })).toBeVisible();
    await handle.dblclick();
    await expect.poll(async () => (await header.boundingBox())!.width).toBeGreaterThan(110);
    await page.reload();
    await expect(header).toBeVisible();
    await shot('columns');

    await control(page, 'Customize view');
    const panel = page.getByRole('dialog', { name: 'Customize view', exact: true });
    const rows = panel.locator('button').filter({ has: page.locator('svg.lucide-chevron-right') });
    await expect(rows).toHaveCount(9);
    const heights = await rows.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().height)
    );
    expect(new Set(heights).size).toBe(1);
    await shot('view-panel');
    await panel.getByRole('button', { name: 'Archive list', exact: true }).click();
    const archive = page.getByRole('alertdialog');
    await expect(archive).toBeVisible();
    await archive.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.keyboard.press('Escape');

    await groupBy(page, false);
    await page.getByRole('button', { name: 'Save view', exact: true }).click();
    await expect
      .poll(
        async () =>
          ((await (await request.get(`/api/lists/${list.id}`)).json()) as TaskList).viewConfig
            .groupByStatus
      )
      .toBe(false);
    await page.goto(url);
    await expect(page.getByTestId('flat-task-body')).toBeVisible();
    await expect(page.locator('tbody[data-status-id]')).toHaveCount(0);
    await expect(page.getByTestId('group-totals')).toHaveCount(0);
    await expect(page.locator('.task-table input')).toHaveCount(0);
    await expect(page.getByTestId('list-totals')).toHaveCount(1);
    await expect(page.locator('.task-row').nth(1)).toContainText(tasks[1].title);
    const source = await page
      .getByRole('button', { name: `Drag ${tasks[2].title}`, exact: true })
      .boundingBox();
    const target = await page.locator('.task-row').nth(1).boundingBox();
    await page.mouse.move(source!.x + source!.width / 2, source!.y + source!.height / 2);
    await page.mouse.down();
    await page.mouse.move(source!.x + source!.width / 2, source!.y + 8, { steps: 3 });
    const moved = page.waitForResponse(
      (response) => response.url().endsWith('/move') && response.request().method() === 'POST'
    );
    await page.mouse.move(target!.x + 50, target!.y + 10, { steps: 15 });
    await page.mouse.up();
    expect((await moved).ok()).toBeTruthy();
    await page.reload();
    await expect(page.locator('.task-row').nth(1)).toContainText(tasks[2].title);
    expect(
      ((await (await request.get(`/api/tasks/${tasks[2].id}`)).json()) as TaskDetail).statusId
    ).toBe(tasks[2].statusId);
    await page.getByRole('button', { name: tasks[0].title, exact: true }).click();
    const details = page.getByRole('dialog', { name: 'Task details', exact: true });
    await details.getByRole('button', { name: 'Next task', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`task=${tasks[2].code}`));
    await details.getByRole('button', { name: 'Close', exact: true }).click();
    await shot('ungrouped');
    await page.getByRole('button', { name: 'User menu', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Settings', exact: true })).toBeVisible();
    await shot('sidebar-menu');
    await accountItem(page, 'Appearance');
    await expect(page.getByRole('menuitemradio', { name: 'Dark', exact: true })).toBeChecked();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.goto(`/projects/${project.id}`);
    await expect(page.getByRole('button', { name: 'Project members', exact: true })).toBeVisible();
    await expect(
      page.locator('main').getByRole('button', { name: 'Create list', exact: true })
    ).toHaveCount(0);
    await page
      .locator('main')
      .getByRole('button', { name: `Project options ${project.name}`, exact: true })
      .click();
    await expect(page.getByRole('menuitem', { name: 'Create list', exact: true })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Rename project', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await shot('project-header');

    await groupBy(page, true);
    await page.getByRole('button', { name: 'Save view', exact: true }).click();
    await expect
      .poll(
        async () =>
          ((await (await request.get(`/api/lists/${list.id}`)).json()) as TaskList).viewConfig
            .groupByStatus
      )
      .toBe(true);
    await page.keyboard.press('Escape');
    for (const width of [360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.getByTestId('mobile-task-list')).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
      ).toBeTruthy();
      for (const name of ['Project members', `Project options ${project.name}`]) {
        const button = page.locator('main').last().getByRole('button', { name, exact: true });
        await expect(button).toBeInViewport();
        const bounds = (await button.boundingBox())!;
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      }
      const row = page.locator(`[data-task-id="${tasks[0].id}"]`);
      expect((await row.boundingBox())!.height).toBeLessThanOrEqual(108);
      await expect(row.getByTestId('mobile-field-summary')).toHaveCount(2);
      await expect(
        row.getByRole('button', { name: `Move up ${tasks[0].title}`, exact: true })
      ).toHaveCount(0);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await shot('mobile-list');
    await page
      .locator(`[data-task-id="${tasks[0].id}"]`)
      .getByTestId('mobile-field-summary')
      .first()
      .click();
    await expect(page).toHaveURL(`/tasks/${tasks[0].code}`);
    await page.goBack();
    await expect(page.getByTestId('mobile-task-list')).toBeVisible();
    await control(page, 'Customize view');
    await expect(page.getByRole('dialog', { name: 'Customize view', exact: true })).toHaveAttribute(
      'data-side',
      'bottom'
    );
    await shot('mobile-view-panel');
    await page.keyboard.press('Escape');
    const mobileRow = page.locator(`[data-task-id="${tasks[0].id}"]`);
    const actions = mobileRow.getByRole('button', {
      name: `Actions ${tasks[0].title}`,
      exact: true,
    });
    const groupRows = (index: number) =>
      page
        .getByRole('region', { name: `Group ${list.statuses[index].name}`, exact: true })
        .locator('li[data-task-id]');
    await actions.click();
    await page.getByRole('menuitem', { name: 'Move to bottom', exact: true }).click();
    await expect
      .poll(async () => {
        const result = await post<TaskQueryResult>(request, `/lists/${list.id}/tasks/query`, {});
        return result.tasks.filter((task) => task.statusId === list.statuses[0].id).at(-1)?.id;
      })
      .toBe(tasks[0].id);
    await page.reload();
    await expect(groupRows(0).last()).toHaveAttribute('data-task-id', tasks[0].id);
    await mobileRow.getByRole('button', { name: 'Mark as done', exact: true }).click();
    await expect
      .poll(
        async () =>
          ((await (await request.get(`/api/tasks/${tasks[0].id}`)).json()) as TaskDetail).statusId
      )
      .toBe(list.statuses[1].id);
    await expect(groupRows(1).first()).toHaveAttribute('data-task-id', tasks[0].id);
    // Completed groups follow the completion date, so their tasks cannot be reordered.
    await actions.click();
    await expect(page.getByRole('menuitem', { name: 'Delete task', exact: true })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Move to bottom', exact: true })).toHaveCount(
      0
    );
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(groupRows(1).first()).toHaveAttribute('data-task-id', tasks[0].id);
    await groupBy(page, false);
    await page.getByRole('button', { name: 'Save view', exact: true }).click();
    await page.goto(url);
    await expect(
      page.getByTestId('mobile-task-list').getByRole('button', { name: /Add task in/ })
    ).toHaveCount(1);
    await expect(
      page.getByRole('button', { name: `Group ${list.statuses[1].name}`, exact: true })
    ).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    expect((await request.post(`/api/projects/${project.id}/archive`)).ok()).toBeTruthy();
    const active = (await (await request.get('/api/projects')).json()) as Project[];
    expect(active.filter((project) => project.name.startsWith('E2E '))).toHaveLength(0);
    console.log('UX3 active_e2e_projects = 0');
  }
});
