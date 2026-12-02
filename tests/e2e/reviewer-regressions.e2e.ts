import { test, expect, control } from './ui';
import { type APIRequestContext, type Page } from '@playwright/test';
import type {
  CustomField,
  Project,
  Task,
  TaskList,
  TaskQueryResult,
} from '../../frontend/src/lib/types';

const projectIds: string[] = [];
const listIds: string[] = [];
async function post<T>(request: APIRequestContext, path: string, data: unknown): Promise<T> {
  const response = await request.post(`/api${path}`, { data });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json() as Promise<T>;
}
async function fixture(request: APIRequestContext) {
  const project = await post<Project>(request, '/projects', { name: `E2E review ${Date.now()}` });
  projectIds.push(project.id);
  const list = await post<TaskList>(request, '/lists', {
    projectId: project.id,
    name: 'E2E First list',
  });
  listIds.push(list.id);
  return { project, list, url: `/projects/${project.id}/lists/${list.id}` };
}
test.afterEach(async ({ request }) => {
  try {
    for (const id of listIds)
      expect((await request.post(`/api/lists/${id}/archive`)).ok()).toBeTruthy();
  } finally {
    for (const id of projectIds)
      expect((await request.post(`/api/projects/${id}/archive`)).ok()).toBeTruthy();
    listIds.length = 0;
    projectIds.length = 0;
  }
});
async function dragTo(page: Page, title: string, target: ReturnType<Page['locator']>) {
  const sourceHandle = page.getByRole('button', { name: `Drag ${title}`, exact: true });
  await sourceHandle.click({ trial: true });
  await target.click({ trial: true });
  const source = await sourceHandle.boundingBox();
  const destination = await target.boundingBox();
  if (!source || !destination) throw new Error('Missing drag target');
  const moved = page.waitForResponse(
    (response) => response.url().endsWith('/move') && response.request().method() === 'POST'
  );
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2 + 8, {
    steps: 3,
  });
  await page.mouse.move(
    destination.x + destination.width / 2,
    destination.y + destination.height / 2,
    { steps: 15 }
  );
  await page.mouse.up();
  expect((await moved).ok()).toBeTruthy();
  await expect(
    page.getByRole('toolbar', { name: 'View controls' }).getByRole('status')
  ).toHaveCount(0);
}

test('review: description flush, failed navigation save, newer draft and retry', async ({
  page,
  request,
}) => {
  const { project, list, url } = await fixture(request);
  const second = await post<TaskList>(request, '/lists', {
    projectId: project.id,
    name: 'E2E Second list',
  });
  listIds.push(second.id);
  await page.goto(url);
  await control(page, 'List actions');
  await page.getByRole('button', { name: 'Add description', exact: true }).click();
  const editor = page.getByRole('textbox', { name: 'List description', exact: true });
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const start = new Promise<void>((resolve) => {
    started = resolve;
  });
  await page.route(
    `**/api/lists/${list.id}`,
    async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      started();
      await gate;
      await route.fulfill({
        status: 409,
        json: { errorCode: 'E2E_DESCRIPTION_FAILURE', message: 'E2E failed save' },
      });
    },
    { times: 1 }
  );
  await editor.fill('E2E First draft');
  await page.getByRole('link', { name: 'E2E Second list', exact: true }).click();
  await start;
  await page.getByRole('link', { name: 'E2E First list', exact: true }).click();
  await expect(editor).toContainText('E2E First draft');
  await editor.fill('E2E Newer draft');
  release();
  await expect(page.getByText('Save failed · draft preserved', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'E2E Second list', exact: true }).click();
  await page.getByRole('link', { name: 'E2E First list', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit list description' })).toContainText(
    'E2E Newer draft'
  );
  await expect
    .poll(
      async () =>
        ((await (await request.get(`/api/lists/${list.id}`)).json()) as TaskList).description
    )
    .toContain('E2E Newer draft');
  await page.getByRole('button', { name: 'Edit list description' }).click();
  await editor.fill('E2E Save on Escape');
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit list description' })).toContainText(
    'E2E Save on Escape'
  );
  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit list description' })).toContainText(
    'E2E Save on Escape'
  );
});

test('review: drag first/last, interleaved groups, collapsed and empty targets', async ({
  page,
  request,
}) => {
  const { list, url } = await fixture(request);
  const [active, completed] = list.statuses;
  const tasks: Task[] = [];
  for (const [title, statusId] of [
    ['E2E A', active.id],
    ['E2E Other', completed.id],
    ['E2E B', active.id],
    ['E2E C', active.id],
    ['E2E D', active.id],
  ]) {
    tasks.push(await post<Task>(request, '/tasks', { listId: list.id, title, statusId }));
  }
  const empty = await post<{ id: string }>(request, `/lists/${list.id}/statuses`, {
    name: 'E2E Empty',
  });
  const order = async (statusId: string) => {
    const result = await post<TaskQueryResult>(request, `/lists/${list.id}/tasks/query`, {});
    return result.tasks.filter((task) => task.statusId === statusId).map((task) => task.title);
  };
  await page.goto(url);
  await dragTo(page, 'E2E A', page.getByRole('button', { name: 'Drag E2E D', exact: true }));
  await expect.poll(() => order(active.id)).toEqual(['E2E B', 'E2E C', 'E2E D', 'E2E A']);
  await dragTo(page, 'E2E A', page.getByRole('button', { name: 'Drag E2E B', exact: true }));
  await expect.poll(() => order(active.id)).toEqual(['E2E A', 'E2E B', 'E2E C', 'E2E D']);
  await dragTo(page, 'E2E D', page.getByRole('button', { name: 'Drag E2E B', exact: true }));
  await expect.poll(() => order(active.id)).toEqual(['E2E A', 'E2E D', 'E2E B', 'E2E C']);
  await page.getByRole('button', { name: 'Group Done', exact: true }).click();
  await dragTo(page, 'E2E A', page.getByRole('button', { name: 'Group Done', exact: true }));
  await expect.poll(() => order(completed.id)).toEqual(['E2E Other', 'E2E A']);
  await dragTo(page, 'E2E B', page.getByRole('button', { name: 'Group E2E Empty', exact: true }));
  await expect.poll(() => order(empty.id)).toEqual(['E2E B']);
  // Keyboard cancellation must not persist a move.
  const handle = page.getByRole('button', { name: 'Drag E2E D', exact: true });
  await handle.focus();
  await handle.press('Space', { delay: 50 });
  await expect(handle).toHaveAttribute('aria-pressed', 'true');
  await handle.press('ArrowDown');
  await expect(page.locator('[id^="DndLiveRegion"]')).toContainText(
    `over droppable area ${tasks.find((task) => task.title === 'E2E C')!.id}`
  );
  await handle.press('Escape');
  await expect(handle).not.toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => order(active.id)).toEqual(['E2E D', 'E2E C']);
  await handle.focus();
  await handle.press('Space', { delay: 50 });
  await expect(handle).toHaveAttribute('aria-pressed', 'true');
  await handle.press('ArrowDown');
  await expect(page.locator('[id^="DndLiveRegion"]')).toContainText(
    `over droppable area ${tasks.find((task) => task.title === 'E2E C')!.id}`
  );
  await handle.press('Space', { delay: 50 });
  await expect.poll(() => order(active.id)).toEqual(['E2E C', 'E2E D']);
  await page.reload();
  await expect(
    page.locator(`tbody[data-status-id="${active.id}"] tr[data-task-id]`).first()
  ).toContainText('E2E C');
});

test('review: Escape cancels status rename without dismissing settings; formulas refresh', async ({
  page,
  request,
}) => {
  const { project, list, url } = await fixture(request);
  const field = await post<CustomField>(request, `/projects/${project.id}/fields`, {
    name: 'E2E Hours',
    type: 'number',
    visibleInListId: list.id,
  });
  const formula = await post<CustomField>(request, `/projects/${project.id}/fields`, {
    name: 'E2E Calculated',
    type: 'formula',
    formula: `{${field.key}} * 2`,
    visibleInListId: list.id,
  });
  const task = await post<Task>(request, '/tasks', {
    listId: list.id,
    statusId: list.statuses[0].id,
    title: 'E2E Formula task',
    values: { [field.id]: '1.25' },
  });
  await page.goto(url);
  await control(page, 'Manage statuses');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Status name To do', exact: true }).click();
  const name = dialog.getByRole('textbox', { name: 'Status name To do', exact: true });
  await name.fill('E2E Cancelled status');
  await name.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'Status name To do', exact: true })
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'E2E Hours E2E Formula task', exact: true }).click();
  const numeric = page.getByRole('textbox', { name: 'E2E Hours E2E Formula task', exact: true });
  await numeric.fill('2.75');
  await numeric.press('Enter');
  await expect(
    page.getByRole('toolbar', { name: 'View controls' }).getByRole('status')
  ).toHaveCount(0);
  const configured = (await (await request.get(`/api/lists/${list.id}`)).json()) as TaskList;
  const columnIndex = configured.columns
    .filter((column) => column.isVisible && column.builtin !== 'tags')
    .findIndex((column) => column.fieldId === formula.id);
  await expect(page.locator(`tr[data-task-id="${task.id}"] td`).nth(columnIndex + 1)).toHaveText(
    '5.5'
  );
});

test('review: concurrent failed list edits restore the confirmed cache value', async ({
  page,
  request,
}) => {
  const { list, url } = await fixture(request);
  await page.goto(url);
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const start = new Promise<void>((resolve) => {
    started = resolve;
  });
  let writes = 0;
  await page.route(`**/api/lists/${list.id}`, async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    writes += 1;
    if (writes === 1) {
      started();
      await gate;
    }
    await route.fulfill({
      status: 409,
      json: { errorCode: 'E2E_RENAME_FAILURE', message: 'E2E rename failed' },
    });
  });
  await page.getByRole('button', { name: 'List actions', exact: true }).click();
  await page.getByRole('button', { name: 'Rename list', exact: true }).click();
  const inlineName = page.getByRole('textbox', { name: 'List name', exact: true });
  await inlineName.fill('E2E First optimistic name');
  await inlineName.press('Enter');
  await start;
  await page
    .getByRole('button', { name: 'List options E2E First optimistic name', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Rename list', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Name', exact: true })
    .fill('E2E Second optimistic name');
  await page.getByRole('dialog').getByRole('button', { name: 'Rename list', exact: true }).click();
  release();
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('Save failed. Try again.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'E2E First list', exact: true })).toBeVisible();
  expect(writes).toBe(2);
  expect(((await (await request.get(`/api/lists/${list.id}`)).json()) as TaskList).name).toBe(
    'E2E First list'
  );
});
