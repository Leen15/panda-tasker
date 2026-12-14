import type { APIRequestContext, Locator } from '@playwright/test';
import { test, expect, searchInput } from './ui';
import type {
  CustomField,
  Project,
  TaskDetail,
  TaskList,
  TaskQueryResult,
} from '../../frontend/src/lib/types';

test.use({ actionTimeout: 15_000 });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('theme', 'dark');
    localStorage.setItem('panda-pwa-dismissed', 'true');
  });
});

async function box(locator: Locator) {
  await expect(locator).toBeVisible();
  return (await locator.boundingBox())!;
}
const statusToggle = (row: Locator) => row.getByRole('button', { name: /^Mark as (not )?done$/ });

async function post<T>(request: APIRequestContext, path: string, data: unknown): Promise<T> {
  const response = await request.post(`/api${path}`, { data });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json() as Promise<T>;
}
async function fixture(request: APIRequestContext) {
  const project = await post<Project>(request, '/projects', { name: `E2E Subtasks ${Date.now()}` });
  let list = await post<TaskList>(request, '/lists', {
    projectId: project.id,
    name: 'E2E Subtasks',
  });
  const amount = await post<CustomField>(request, `/projects/${project.id}/fields`, {
    name: 'Amount',
    type: 'currency',
    visibleInListId: list.id,
  });
  list = (await (await request.get(`/api/lists/${list.id}`)).json()) as TaskList;
  const amountColumn = list.columns.find((column) => column.fieldId === amount.id)!;
  expect(
    (
      await request.patch(`/api/lists/${list.id}/columns/${amountColumn.id}`, {
        data: { aggregation: 'sum' },
      })
    ).ok()
  ).toBeTruthy();
  const parent = await post<TaskDetail>(request, '/tasks', {
    listId: list.id,
    title: 'E2E Parent',
    values: { [amount.id]: '0.1' },
  });
  const child = await post<TaskDetail>(request, '/tasks', {
    listId: list.id,
    title: 'E2E First child',
    parentId: parent.id,
    statusId: list.statuses[1].id,
    values: { [amount.id]: '0.2' },
  });
  const standalone = await post<TaskDetail>(request, '/tasks', {
    listId: list.id,
    title: 'E2E Standalone',
  });
  const query = () => post<TaskQueryResult>(request, `/lists/${list.id}/tasks/query`, {});
  return {
    project,
    list,
    parent,
    child,
    standalone,
    amountColumn,
    query,
    url: `/projects/${project.id}/lists/${list.id}`,
  };
}

test('subtasks: row and modal creation, persistent collapse, sibling drag, grouping, filters and backend totals', async ({
  page,
  request,
}) => {
  const f = await fixture(request);
  try {
    await page.goto(f.url);
    const parentRow = page.locator(`tr[data-task-id="${f.parent.id}"]`);
    const childRow = page.locator(`tr[data-task-id="${f.child.id}"]`);
    const standaloneRow = page.locator(`tr[data-task-id="${f.standalone.id}"]`);
    const toggle = parentRow.getByTestId('subtask-toggle');
    const indicator = parentRow.getByTestId('subtask-count');
    const parentTitle = parentRow.getByRole('button', { name: f.parent.title, exact: true });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(childRow).toHaveCount(0);
    expect((await box(statusToggle(parentRow))).x).toBe((await box(statusToggle(standaloneRow))).x);
    expect((await box(parentTitle)).x).toBe(
      (await box(standaloneRow.getByRole('button', { name: f.standalone.title, exact: true }))).x
    );
    expect((await box(toggle)).x + (await box(toggle)).width).toBeLessThanOrEqual(
      (await box(statusToggle(parentRow))).x
    );
    expect((await box(indicator)).x).toBeGreaterThanOrEqual(
      (await box(parentTitle)).x + (await box(parentTitle)).width
    );
    await expect(indicator).toHaveText('1');
    await expect(standaloneRow.getByTestId('subtask-toggle')).toHaveCount(0);
    await page.screenshot({
      path: '/tmp/codex-delegate/pt-sub-ux-desktop-collapsed.png',
      fullPage: true,
    });
    const gutter = parentRow.getByTestId('task-gutter');
    const parentCheck = parentRow.getByRole('checkbox').first();
    const standaloneCheck = standaloneRow.getByRole('checkbox').first();
    const handle = parentRow.getByRole('button', { name: 'Drag E2E Parent', exact: true });
    const all = page.getByRole('checkbox', { name: 'Select all in E2E Subtasks', exact: true });
    const group = page.getByRole('checkbox', {
      name: `Select group ${f.list.statuses[0].name}`,
      exact: true,
    });
    const opacity = (control: Locator) =>
      control.evaluate((element) => {
        let opacity = 1;
        for (let node: Element | null = element; node; node = node.parentElement)
          opacity *= Number(getComputedStyle(node).opacity);
        return opacity;
      });
    await page.mouse.move(0, 0);
    await expect.poll(() => opacity(parentCheck)).toBe(0);
    await expect.poll(() => opacity(handle)).toBe(0);
    await expect(toggle).toBeVisible();
    expect((await box(gutter)).width).toBe(60);
    expect((await box(statusToggle(parentRow))).x - (await box(parentRow)).x).toBeLessThanOrEqual(
      60
    );
    expect((await box(toggle)).x + (await box(toggle)).width).toBe(
      (await box(statusToggle(parentRow))).x
    );
    expect((await box(all)).x).toBe((await box(parentCheck)).x);
    expect((await box(group)).x).toBe((await box(parentCheck)).x);
    await page.screenshot({ path: '/tmp/codex-delegate/pt-gutter-rest.png', fullPage: true });
    await parentRow.hover();
    await expect.poll(() => opacity(parentCheck)).toBe(1);
    await expect.poll(() => opacity(handle)).toBe(1);
    await page.screenshot({ path: '/tmp/codex-delegate/pt-gutter-hover.png', fullPage: true });
    await parentCheck.click();
    await page.mouse.move(0, 0);
    await expect.poll(() => opacity(standaloneCheck)).toBe(1);
    await expect(parentRow).toHaveAttribute('aria-selected', 'true');
    await page.screenshot({ path: '/tmp/codex-delegate/pt-gutter-selection.png', fullPage: true });
    await all.click();
    await expect(parentCheck).toBeChecked();
    await expect(standaloneCheck).toBeChecked();
    await expect(all).toBeChecked();
    await all.click();
    await expect(parentCheck).not.toBeChecked();
    await expect(standaloneCheck).not.toBeChecked();
    await parentCheck.focus();
    await expect.poll(() => opacity(handle)).toBe(1);
    await parentCheck.press('Space');
    await expect(parentCheck).toBeChecked();
    await parentCheck.press('Space');
    await parentCheck.evaluate((element: HTMLElement) => element.blur());
    const footer = page.getByTestId('list-totals');
    await expect(footer.locator(`[data-aggregate-column="${f.amountColumn.id}"]`)).toContainText(
      '0.30'
    );
    const initialTotal = await footer.textContent();
    await indicator.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(childRow).toHaveAttribute('data-parent-id', f.parent.id);
    expect((await box(statusToggle(childRow))).x).toBe((await box(parentTitle)).x);
    await page.mouse.move(0, 0);
    await page.screenshot({ path: '/tmp/codex-delegate/pt-gutter-expanded.png', fullPage: true });
    expect((await box(childRow)).height).toBe((await box(parentRow)).height);
    await expect(childRow.getByTestId('subtask-toggle')).toHaveCount(0);
    await expect(childRow.getByTestId('subtask-count')).toHaveCount(0);
    await indicator.focus();
    await indicator.press('Enter');
    await expect(childRow).toHaveCount(0);
    await toggle.focus();
    await toggle.press('Space');
    await expect(childRow).toBeVisible();
    expect(
      (await childRow.getByRole('button', { name: f.child.title, exact: true }).boundingBox())!.x
    ).toBeGreaterThan(
      (await parentRow.getByRole('button', { name: f.parent.title, exact: true }).boundingBox())!.x
    );
    await expect(childRow.locator('xpath=ancestor::tbody')).toHaveAttribute(
      'data-status-id',
      f.parent.statusId
    );
    await expect(footer).toHaveText(initialTotal!);
    await parentRow.getByRole('button', { name: 'Actions E2E Parent' }).click();
    await page.getByRole('menuitem', { name: 'Add subtask', exact: true }).click();
    const input = page.getByTestId('inline-subtask-add').getByRole('textbox');
    await input.fill('E2E Row child');
    await input.press('Enter');
    await expect(page.getByRole('button', { name: 'E2E Row child', exact: true })).toBeVisible();
    await expect
      .poll(
        async () => (await f.query()).tasks.find((task) => task.title === 'E2E Row child')?.parentId
      )
      .toBe(f.parent.id);
    const rowChild = (await f.query()).tasks.find((task) => task.title === 'E2E Row child')!;
    expect(rowChild.parentId).toBe(f.parent.id);
    await expect(
      page
        .locator(`tr[data-task-id="${rowChild.id}"]`)
        .getByRole('button', { name: 'Amount E2E Row child', exact: true })
    ).toHaveText('');
    await parentRow.getByRole('button', { name: f.parent.title, exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Task details' });
    await modal.getByRole('button', { name: 'Add subtask', exact: true }).click();
    await modal.getByRole('textbox', { name: 'Add task in E2E Parent' }).fill('E2E Modal child');
    await modal.getByRole('textbox', { name: 'Add task in E2E Parent' }).press('Enter');
    await expect(modal.getByRole('button', { name: 'E2E Modal child', exact: true })).toBeVisible();
    await modal.getByRole('button', { name: 'Close', exact: true }).click();
    await expect
      .poll(
        async () => (await f.query()).tasks.filter((task) => task.parentId === f.parent.id).length
      )
      .toBe(3);
    // Keyboard drag cannot leave the sibling scope or change a child's status.
    const childHandle = page.getByRole('button', { name: 'Drag E2E Row child', exact: true });
    await childHandle.focus();
    await childHandle.press('Space', { delay: 50 });
    await expect(childHandle).toHaveAttribute('aria-pressed', 'true');
    await childHandle.press('ArrowUp');
    await expect(page.locator('[id^="DndLiveRegion"]')).toContainText(
      `over droppable area ${f.child.id}`
    );
    await childHandle.press('Space', { delay: 50 });
    await expect
      .poll(async () =>
        (await f.query()).tasks
          .filter((task) => task.parentId === f.parent.id)
          .map((task) => task.title)
      )
      .toEqual(['E2E Row child', 'E2E First child', 'E2E Modal child']);
    await page.getByRole('button', { name: 'Collapse all subtasks' }).click();
    await expect(childRow).toHaveCount(0);
    await expect(footer).toHaveText(initialTotal!);
    await page.reload();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('button', { name: 'Expand all subtasks' }).click();
    await page.reload();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(childRow).toBeVisible();
    await page.screenshot({
      path: '/tmp/codex-delegate/pt-sub-ux-desktop-expanded.png',
      fullPage: true,
    });
    const search = await searchInput(page, 'Search in E2E Subtasks');
    await search.fill('First child');
    await search.press('Tab');
    await expect(page.locator('.task-row')).toHaveCount(1);
    await expect(
      childRow.getByRole('button', { name: 'Parent: E2E Parent', exact: true })
    ).toBeVisible();
    await expect(footer.locator(`[data-aggregate-column="${f.amountColumn.id}"]`)).toContainText(
      '0.20'
    );
    await childRow.getByRole('button', { name: 'Parent: E2E Parent', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/tasks/${f.parent.id}$`));
  } finally {
    expect((await request.post(`/api/projects/${f.project.id}/archive`)).ok()).toBeTruthy();
  }
});

test('subtasks: mobile indentation, row creation, parent link and removal in the task page', async ({
  page,
  request,
}) => {
  const f = await fixture(request);
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(f.url);
    const parent = page.locator(`li[data-task-id="${f.parent.id}"]`);
    const standalone = page.locator(`li[data-task-id="${f.standalone.id}"]`);
    const indicator = parent.getByTestId('subtask-count');
    const parentTitle = parent.getByRole('button', { name: f.parent.title, exact: true });
    expect((await box(statusToggle(parent))).x).toBe((await box(statusToggle(standalone))).x);
    expect((await box(indicator)).x).toBeGreaterThanOrEqual(
      (await box(parentTitle)).x + (await box(parentTitle)).width
    );
    await indicator.click();
    const child = page.locator(`li[data-task-id="${f.child.id}"]`);
    await expect(child).toHaveCSS('padding-left', '32px');
    await expect(parent).toHaveCSS('padding-left', '0px');
    expect(
      Math.abs(
        (await box(statusToggle(child).locator('svg'))).x -
          (await box(parentTitle.locator('span'))).x
      )
    ).toBeLessThanOrEqual(4);
    await expect(child.getByTestId('subtask-toggle')).toHaveCount(0);
    expect(
      (await child.getByRole('button', { name: f.child.title, exact: true }).boundingBox())!.x
    ).toBeGreaterThan(
      (await parent.getByRole('button', { name: f.parent.title, exact: true }).boundingBox())!.x
    );
    await parent.getByRole('button', { name: 'Actions E2E Parent' }).click();
    await page.getByRole('menuitem', { name: 'Add subtask', exact: true }).click();
    await page.getByTestId('inline-subtask-add').getByRole('textbox').fill('E2E Mobile child');
    await page.getByTestId('inline-subtask-add').getByRole('textbox').press('Enter');
    await expect(page.getByRole('button', { name: 'E2E Mobile child', exact: true })).toBeVisible();
    await expect
      .poll(
        async () =>
          (await f.query()).tasks.find((task) => task.title === 'E2E Mobile child')?.parentId
      )
      .toBe(f.parent.id);
    await page.screenshot({ path: '/tmp/codex-delegate/pt-sub-ux-mobile.png', fullPage: true });
    await child.getByRole('button', { name: f.child.title, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/tasks/${f.child.code}$`));
    await expect(
      page.getByRole('button', { name: 'Parent: E2E Parent', exact: true })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Remove from parent', exact: true }).click();
    await expect
      .poll(
        async () =>
          ((await (await request.get(`/api/tasks/${f.child.id}`)).json()) as TaskDetail).parentId
      )
      .toBeNull();
    await page.getByRole('button', { name: 'Set parent', exact: true }).click();
    await page
      .getByRole('combobox', { name: 'Search for a parent task', exact: true })
      .fill('E2E Parent');
    await page.getByRole('option', { name: 'E2E Parent', exact: true }).click();
    await expect
      .poll(
        async () =>
          ((await (await request.get(`/api/tasks/${f.child.id}`)).json()) as TaskDetail).parentId
      )
      .toBe(f.parent.id);
  } finally {
    expect((await request.post(`/api/projects/${f.project.id}/archive`)).ok()).toBeTruthy();
  }
});

test('unfiltered inline status changes reuse rows and refresh only backend totals', async ({
  page,
  request,
}) => {
  const f = await fixture(request);
  try {
    await page.goto(f.url);
    const row = page.locator(`tr[data-task-id="${f.standalone.id}"]`);
    await expect(row.getByTestId('task-status-chip')).toBeVisible();
    const queries: number[] = [];
    page.on('request', (req) => {
      if (req.url().endsWith(`/lists/${f.list.id}/tasks/query`))
        queries.push((req.postDataJSON() as { limit: number }).limit);
    });
    await row.getByTestId('task-status-chip').click();
    const summary = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/lists/${f.list.id}/tasks/query`) &&
        (response.request().postDataJSON() as { limit: number }).limit === 1
    );
    await page.getByRole('menuitem', { name: f.list.statuses[1].name, exact: true }).click();
    expect((await summary).ok()).toBeTruthy();
    await expect(row.getByTestId('task-status-chip')).toHaveText(f.list.statuses[1].name);
    expect(queries).toEqual([1]);
    expect(
      ((await (await request.get(`/api/tasks/${f.standalone.id}`)).json()) as TaskDetail).statusId
    ).toBe(f.list.statuses[1].id);
  } finally {
    expect((await request.post(`/api/projects/${f.project.id}/archive`)).ok()).toBeTruthy();
  }
});
