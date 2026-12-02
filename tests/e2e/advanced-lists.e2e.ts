import {
  sortTags,
  test,
  expect,
  chooseOption,
  control,
  searchInput,
  closeView,
  addTaskInput,
} from './ui';
import { type APIRequestContext, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import type {
  CustomField,
  Project,
  Tag,
  Task,
  TaskList,
  TaskQueryResult,
} from '../../frontend/src/lib/types';

let project: Project;
let lists: TaskList[];
async function json<T>(request: APIRequestContext, path: string, data?: unknown): Promise<T> {
  const response =
    data === undefined
      ? await request.get(`/api${path}`)
      : await request.post(`/api${path}`, { data });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json() as Promise<T>;
}
async function query(request: APIRequestContext, list = lists[0]) {
  return json<TaskQueryResult>(request, `/lists/${list.id}/tasks/query`, {});
}
async function task(
  request: APIRequestContext,
  title: string,
  list = lists[0],
  extra: Record<string, unknown> = {}
) {
  return json<Task>(request, '/tasks', {
    title: `E2E ${title}`,
    listId: list.id,
    statusId: list.statuses[0].id,
    ...extra,
  });
}
async function openList(page: Page, list = lists[0]) {
  await page.goto(`/projects/${project.id}/lists/${list.id}`);
  await expect(page.getByRole('table', { name: `Tasks in ${list.name}` })).toBeVisible();
}
async function bulk(page: Page, label: string, configure?: () => Promise<void>) {
  await page
    .getByRole('toolbar', { name: 'Bulk actions' })
    .getByRole('button', { name: label, exact: true })
    .click();
  if (configure) await configure();
  const response = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/tasks/bulk') && response.request().method() === 'POST'
  );
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  expect((await response).ok()).toBeTruthy();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('toolbar', { name: 'Bulk actions' })).toHaveCount(0);
}

test.beforeEach(async ({ request }) => {
  project = await json<Project>(request, '/projects', { name: `E2E M4 ${Date.now()}` });
  lists = [];
  for (const name of ['Origine', 'Seconda', 'Destinazione'])
    lists.push(
      await json<TaskList>(request, '/lists', { projectId: project.id, name: `E2E ${name}` })
    );
});
test.afterEach(async ({ request }) => {
  for (const list of lists ?? [])
    expect((await request.post(`/api/lists/${list.id}/archive`)).ok()).toBeTruthy();
  if (project)
    expect((await request.post(`/api/projects/${project.id}/archive`)).ok()).toBeTruthy();
  const active = await json<Project[]>(request, '/projects');
  expect(active.filter((project) => project.name.startsWith('E2E '))).toEqual([]);
  console.log('M4 cleanup: zero active E2E projects');
});

test('M4: Shift selection, atomic bulk status across lists, tags, duplication, move and archive', async ({
  page,
  request,
}) => {
  const keep = await json<Tag>(request, `/projects/${project.id}/tags`, {
    name: 'E2E Preserve',
    color: 'blue',
  });
  const add = await json<Tag>(request, `/projects/${project.id}/tags`, {
    name: 'E2E Bulk',
    color: 'green',
  });
  const a = await task(request, 'Alpha', lists[0], { tagIds: [keep.id] });
  const b = await task(request, 'Beta');
  const c = await task(request, 'Gamma');
  const d = await task(request, 'Delta', lists[1]);
  await openList(page);
  await page.getByRole('checkbox', { name: 'Select E2E Alpha', exact: true }).click();
  await page
    .getByRole('checkbox', { name: 'Select E2E Gamma', exact: true })
    .click({ modifiers: ['Shift'] });
  await expect(page.getByRole('toolbar', { name: 'Bulk actions' })).toContainText('3 selected');
  await expect(page.getByRole('checkbox', { name: 'Select E2E Beta', exact: true })).toBeChecked();
  const completed = lists[0].statuses.at(-1)!;
  await bulk(page, 'Change status', async () =>
    chooseOption(
      page.getByLabel(`Status for ${lists[0].name}`, { exact: true }),
      completed.id
    ).then(() => {})
  );
  await expect
    .poll(async () => (await query(request)).tasks.every((task) => task.statusId === completed.id))
    .toBeTruthy();
  await page.goto(`/projects/${project.id}`);
  await page.getByRole('checkbox', { name: 'Select E2E Alpha', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Select E2E Delta', exact: true }).click();
  await page
    .getByRole('toolbar', { name: 'Bulk actions' })
    .getByRole('button', { name: 'Change status', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toContainText('Choose a status for each list');
  await chooseOption(
    page.getByLabel(`Status for ${lists[0].name}`, { exact: true }),
    lists[0].statuses[1].id
  );
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true })
  ).toBeDisabled();
  await chooseOption(
    page.getByLabel(`Status for ${lists[1].name}`, { exact: true }),
    lists[1].statuses[1].id
  );
  const crossResponse = page.waitForResponse((response) =>
    response.url().endsWith('/api/tasks/bulk')
  );
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  const cross = await crossResponse;
  expect(cross.ok()).toBeTruthy();
  expect(cross.request().postDataJSON()).toMatchObject({
    action: {
      type: 'set_status',
      statusByList: {
        [lists[0].id]: lists[0].statuses[1].id,
        [lists[1].id]: lists[1].statuses[1].id,
      },
    },
  });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect
    .poll(async () => (await json<Task>(request, `/tasks/${d.id}`)).statusId)
    .toBe(lists[1].statuses[1].id);
  await openList(page);
  await page.getByRole('checkbox', { name: `Select all in ${lists[0].name}`, exact: true }).click();
  await bulk(page, 'Add tags', async () =>
    page.getByRole('dialog').getByRole('checkbox', { name: add.name, exact: true }).check()
  );
  await expect
    .poll(async () => (await json<Task>(request, `/tasks/${a.id}`)).tagIds.sort())
    .toEqual([keep.id, add.id].sort());
  await page.getByRole('checkbox', { name: `Select all in ${lists[0].name}`, exact: true }).click();
  await bulk(page, 'Remove tags', async () =>
    page.getByRole('dialog').getByRole('checkbox', { name: add.name, exact: true }).check()
  );
  expect((await json<Task>(request, `/tasks/${a.id}`)).tagIds).toEqual([keep.id]);
  await page.getByRole('checkbox', { name: 'Select E2E Alpha', exact: true }).click();
  await bulk(page, 'Duplicate');
  await expect.poll(async () => (await query(request)).total).toBe(4);
  await page.getByRole('checkbox', { name: 'Select E2E Beta', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Select E2E Gamma', exact: true }).click();
  await bulk(page, 'Move', async () => {
    await chooseOption(page.getByLabel('Destination list', { exact: true }), lists[2].id);
    await expect(
      page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true })
    ).toBeDisabled();
    await chooseOption(
      page.getByLabel('Destination status', { exact: true }),
      lists[2].statuses[1].id
    );
  });
  const moved = await query(request, lists[2]);
  expect(moved.tasks.map((task) => task.id).sort()).toEqual([b.id, c.id].sort());
  expect(moved.tasks.every((task) => task.statusId === lists[2].statuses[1].id)).toBeTruthy();
  await page.locator(`tr[data-task-id="${a.id}"]`).getByRole('checkbox').click();
  await page.getByRole('link', { name: lists[2].name, exact: true }).click();
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('toolbar', { name: 'Bulk actions' })).toHaveCount(0);
  await page
    .getByRole('checkbox', { name: `Select group ${lists[2].statuses[1].name}`, exact: true })
    .click();
  await bulk(page, 'Archive');
  await expect.poll(async () => (await query(request, lists[2])).total).toBe(0);
  expect((await json<Task>(request, `/tasks/${b.id}`)).archivedAt).not.toBeNull();
});

test('M4: combined filters, URL, sorting, authoritative totals and add in filtered group', async ({
  page,
  request,
}) => {
  const field = await json<CustomField>(request, `/projects/${project.id}/fields`, {
    name: 'E2E Importo',
    type: 'number',
    visibleInListId: lists[0].id,
  });
  const tag = await json<Tag>(request, `/projects/${project.id}/tags`, {
    name: 'E2E Filtro',
    color: 'blue',
  });
  const configured = await json<TaskList>(request, `/lists/${lists[0].id}`);
  const column = configured.columns.find((column) => column.fieldId === field.id)!;
  expect(
    (
      await request.patch(`/api/lists/${lists[0].id}/columns/${column.id}`, {
        data: { aggregation: 'sum' },
      })
    ).ok()
  ).toBeTruthy();
  await task(request, 'Alpha uno', lists[0], {
    dueDate: '2026-11-10',
    tagIds: [tag.id],
    values: { [field.id]: '10.1' },
  });
  await task(request, 'Alpha due', lists[0], {
    dueDate: '2026-11-20',
    tagIds: [tag.id],
    values: { [field.id]: '20.2' },
  });
  await task(request, 'Altro', lists[0], { values: { [field.id]: '100' } });
  await openList(page);
  const total = page.getByTestId('list-totals').locator(`[data-aggregate-column="${column.id}"]`);
  await expect(total).toHaveText('130.3');
  await (await searchInput(page, `Search in ${lists[0].name}`)).fill('Alpha');
  await expect(page.locator('.task-row')).toHaveCount(2);
  await expect(total).toHaveText('30.3');
  expect(JSON.parse(new URL(page.url()).searchParams.get('views')!)[lists[0].id].search).toBe(
    'Alpha'
  );
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('checkbox', { name: lists[0].statuses[0].name, exact: true })
    .click();
  await page.getByRole('dialog').getByRole('checkbox', { name: tag.name, exact: true }).check();
  await page.getByLabel('Due from', { exact: true }).fill('2026-11-01');
  await page.getByLabel('Due to', { exact: true }).fill('2026-11-15');
  await chooseOption(page.getByLabel('Filter field', { exact: true }), field.id);
  await chooseOption(page.getByLabel('Filter operator', { exact: true }), 'gte');
  await page.getByLabel('Filter value', { exact: true }).fill('10');
  await page.getByRole('button', { name: 'Add condition', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.task-row')).toHaveCount(1);
  await expect(total).toHaveText('10.1');
  await expect(
    page.getByTestId('group-totals').first().locator(`[data-aggregate-column="${column.id}"]`)
  ).toHaveText('10.1');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Sort Task', exact: true }).click();
  expect(JSON.parse(new URL(page.url()).searchParams.get('views')!)[lists[0].id].sort).toEqual([
    { column: 'title', direction: 'asc' },
  ]);
  await page.reload();
  await expect(page.locator('.task-row')).toHaveCount(1);
  await expect(total).toHaveText('10.1');
  await page.getByRole('checkbox', { name: 'Select E2E Alpha uno', exact: true }).click();
  await expect(page.getByRole('toolbar', { name: 'Bulk actions' })).toContainText('1 selected');
  await mkdir('/tmp/codex-delegate', { recursive: true });
  await page.screenshot({ path: '/tmp/codex-delegate/pt-m4.png', fullPage: true });
  await page
    .getByRole('toolbar', { name: 'Bulk actions' })
    .getByRole('button', { name: 'Deselect', exact: true })
    .click();
  await control(page, 'Save view');
  await expect
    .poll(
      async () =>
        (await json<TaskList>(request, `/lists/${lists[0].id}`)).viewConfig.filters?.search
    )
    .toBe('Alpha');
  await page.goto(`/projects/${project.id}/lists/${lists[0].id}`);
  await expect(page.locator('.task-row')).toHaveCount(1);
  await control(page, 'Reset view');
  await expect(page.locator('.task-row')).toHaveCount(3);
  await sortTags(page, 'asc');
  await expect(page.locator('.task-row').last()).toContainText('E2E Altro');
  expect(JSON.parse(new URL(page.url()).searchParams.get('views')!)[lists[0].id].sort).toEqual([
    { column: 'tags', direction: 'asc' },
  ]);
  await sortTags(page, 'desc');
  await expect(page.locator('.task-row').last()).toContainText('E2E Altro');
  await sortTags(page, '');
  await page.getByRole('button', { name: 'Sort Task', exact: true }).click();
  await expect(page.locator('.task-row').first()).toContainText('E2E Alpha due');
  await page.getByRole('button', { name: 'Sort Task', exact: true }).click();
  await expect(page.locator('.task-row').first()).toContainText('E2E Altro');
  await page.getByRole('button', { name: 'Sort Task', exact: true }).click();
  await expect(page.locator('.task-row').first()).toContainText('E2E Alpha uno');
  await (await searchInput(page, `Search in ${lists[0].name}`)).fill('Nuova');
  const add = await addTaskInput(page, lists[0].statuses[0].name);
  await add.fill('E2E Nuova filtrata');
  await add.press('Enter');
  await expect(page.locator('.task-row')).toHaveCount(1);
  await expect
    .poll(async () =>
      (await query(request)).tasks.some(
        (task) => task.title === 'E2E Nuova filtrata' && task.statusId === lists[0].statuses[0].id
      )
    )
    .toBeTruthy();
});

test('M4: column visibility, keyboard drag order, width and aggregation persist after reload', async ({
  page,
  request,
}) => {
  await task(request, 'Columns');
  await openList(page);
  await control(page, 'Columns');
  await page.getByRole('checkbox', { name: 'Due', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Due', exact: true })).not.toBeChecked();
  const handle = page.getByRole('button', { name: 'Reorder column Status', exact: true });
  await expect(handle).toBeEnabled();
  await handle.focus();
  await handle.press('Space', { delay: 50 });
  await expect(handle).toHaveAttribute('aria-pressed', 'true');
  await handle.press('ArrowUp');
  await expect(
    page
      .locator('[id^="DndLiveRegion"]')
      .filter({ hasText: `over droppable area ${lists[0].columns[0].id}` })
  ).toHaveCount(1);
  await handle.press('Space', { delay: 50 });
  await expect
    .poll(async () => (await json<TaskList>(request, `/lists/${lists[0].id}`)).columns[0].builtin)
    .toBe('status');
  await chooseOption(page.getByLabel('Aggregation Task', { exact: true }), 'count');
  await page.keyboard.press('Escape');
  await closeView(page);
  const resize = page.getByRole('separator', { name: 'Resize Task', exact: true });
  const targetWidth = Math.min(
    1200,
    Math.round(
      (await page.getByRole('columnheader', { name: 'Task', exact: true }).boundingBox())!.width
    ) + 20
  );
  await resize.focus();
  await resize.press('ArrowRight');
  await expect
    .poll(
      async () =>
        (await json<TaskList>(request, `/lists/${lists[0].id}`)).columns.find(
          (column) => column.builtin === 'title'
        )?.width
    )
    .toBe(targetWidth);
  await page.reload();
  await expect(page.getByRole('columnheader', { name: /^Tag/ })).toHaveCount(0);
  await expect(page.getByRole('table')).toBeVisible();
  const headers = await page.getByRole('table').locator('thead th').allTextContents();
  expect(headers[1]).toContain('Status');
  expect(headers[2]).toContain('Task');
  const persisted = await json<TaskList>(request, `/lists/${lists[0].id}`);
  const title = persisted.columns.find((column) => column.builtin === 'title')!;
  await expect(page.getByRole('table').locator('col').nth(2)).toHaveAttribute(
    'style',
    new RegExp(`width: ${targetWidth}px`)
  );
  await expect(
    page.getByTestId('list-totals').locator(`[data-aggregate-column="${title.id}"]`)
  ).toHaveText('1');
});

test('M4: number and formula field UI, autocomplete, validation, inline and drawer values, totals', async ({
  page,
  request,
}) => {
  const a = await task(request, 'Calcolo');
  await openList(page);
  await control(page, 'Fields');
  await page.getByRole('button', { name: 'New field', exact: true }).click();
  await page.getByLabel('Field name', { exact: true }).fill('E2E Ore');
  await chooseOption(page.getByLabel('Field type', { exact: true }), 'number');
  await page.getByRole('button', { name: 'Save field', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('E2E Ore', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'New field', exact: true }).click();
  await page.getByLabel('Field name', { exact: true }).fill('E2E Costo');
  await chooseOption(page.getByLabel('Field type', { exact: true }), 'formula');
  await page.getByLabel('Formula', { exact: true }).fill('{missing} * 2');
  await page.getByRole('button', { name: 'Save field', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('FORMULA_INVALID');
  await page.getByLabel('Formula', { exact: true }).fill('{e2e_');
  await page.getByRole('option', { name: 'E2E Ore · {e2e_ore}', exact: true }).click();
  await expect(page.getByLabel('Formula', { exact: true })).toHaveValue('{e2e_ore}');
  await page.getByLabel('Formula', { exact: true }).fill('{e2e_ore} * 25');
  await page.getByRole('button', { name: 'Save field', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('E2E Costo', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Delete field E2E Ore', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm field deletion', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
    'FIELD_IN_USE_BY_FORMULA'
  );
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Edit field E2E Ore', exact: true }).click();
  await page.getByLabel('Field name', { exact: true }).fill('E2E Ore lavorate');
  await expect(page.getByLabel('Field type', { exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Save field', exact: true }).click();
  await expect(
    page.getByRole('dialog').getByText('E2E Ore lavorate', { exact: true })
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await control(page, 'Columns');
  await chooseOption(page.getByLabel('Aggregation E2E Ore lavorate', { exact: true }), 'sum');
  await chooseOption(page.getByLabel('Aggregation E2E Costo', { exact: true }), 'sum');
  await page.keyboard.press('Escape');
  await closeView(page);
  await page.getByRole('button', { name: 'E2E Ore lavorate E2E Calcolo', exact: true }).click();
  const edit = page.getByRole('textbox', { name: 'E2E Ore lavorate E2E Calcolo', exact: true });
  await edit.fill('1.1');
  await edit.press('Enter');
  const fields = await json<CustomField[]>(request, `/projects/${project.id}/fields`);
  const number = fields.find((field) => field.key === 'e2e_ore')!;
  const formula = fields.find((field) => field.key === 'e2e_costo')!;
  const configured = await json<TaskList>(request, `/lists/${lists[0].id}`);
  const numberCol = configured.columns.find((column) => column.fieldId === number.id)!;
  const formulaCol = configured.columns.find((column) => column.fieldId === formula.id)!;
  await expect(
    page.getByTestId('list-totals').locator(`[data-aggregate-column="${numberCol.id}"]`)
  ).toHaveText('1.1');
  await expect(
    page.getByTestId('list-totals').locator(`[data-aggregate-column="${formulaCol.id}"]`)
  ).toHaveText('27.5');
  await expect(page.locator(`tr[data-task-id="${a.id}"]`)).toContainText('27.5');
  await page.getByRole('button', { name: 'E2E Calcolo', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Task details' });
  await drawer.getByRole('button', { name: 'E2E Ore lavorate E2E Calcolo', exact: true }).click();
  const drawerEdit = drawer.getByRole('textbox', {
    name: 'E2E Ore lavorate E2E Calcolo',
    exact: true,
  });
  await drawerEdit.fill('2.2');
  await drawerEdit.press('Enter');
  await expect(drawer.getByText('55', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(
    page.getByTestId('list-totals').locator(`[data-aggregate-column="${formulaCol.id}"]`)
  ).toHaveText('55');
  await page.reload();
  expect((await json<Task>(request, `/tasks/${a.id}`)).values[formula.id]).toBe('55');
  await control(page, 'Fields');
  await page.getByRole('button', { name: 'Delete field E2E Costo', exact: true }).click();
  const deleted = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/fields/${formula.id}`) &&
      response.request().method() === 'DELETE'
  );
  await page.getByRole('button', { name: 'Confirm field deletion', exact: true }).click();
  expect((await deleted).status()).toBe(204);
  await expect(
    page.getByRole('button', { name: 'Delete field E2E Costo', exact: true })
  ).toHaveCount(0);
  expect(
    (await json<CustomField[]>(request, `/projects/${project.id}/fields`)).some(
      (field) => field.id === formula.id
    )
  ).toBeFalsy();
});

test('M4: remaining custom field types persist inline values and render in drawer', async ({
  page,
  request,
}) => {
  const a = await task(request, 'Tipi');
  await openList(page);
  await control(page, 'Fields');
  const definitions = [
    ['E2E Testo', 'text'],
    ['E2E Valuta', 'currency'],
    ['E2E Data', 'date'],
    ['E2E Checkbox', 'checkbox'],
    ['E2E Scelta', 'select'],
  ] as const;
  for (const [name, type] of definitions) {
    await page.getByRole('button', { name: 'New field', exact: true }).click();
    await page.getByLabel('Field name', { exact: true }).fill(name);
    await chooseOption(page.getByLabel('Field type', { exact: true }), type);
    if (type === 'currency') await page.getByLabel('ISO currency', { exact: true }).fill('USD');
    if (type === 'select') {
      await page.getByRole('button', { name: 'Add option', exact: true }).click();
      await page.getByLabel('Option 1', { exact: true }).fill('E2E Opzione');
    }
    await page.getByRole('button', { name: 'Save field', exact: true }).click();
    await expect(page.getByRole('dialog').getByText(name, { exact: true })).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'E2E Testo E2E Tipi', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'E2E Testo E2E Tipi', exact: true })
    .fill('E2E Nota reale');
  await page.getByRole('textbox', { name: 'E2E Testo E2E Tipi', exact: true }).press('Enter');
  await page.getByRole('button', { name: 'E2E Valuta E2E Tipi', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'E2E Valuta E2E Tipi', exact: true })
    .fill('12345678901234.12');
  await page.getByRole('textbox', { name: 'E2E Valuta E2E Tipi', exact: true }).press('Enter');
  await page.getByRole('checkbox', { name: 'E2E Checkbox E2E Tipi', exact: true }).click();
  await expect(
    page.getByRole('checkbox', { name: 'E2E Checkbox E2E Tipi', exact: true })
  ).toBeChecked();
  await chooseOption(page.getByRole('combobox', { name: 'E2E Scelta E2E Tipi', exact: true }), {
    label: 'E2E Opzione',
  });
  await page.getByRole('button', { name: 'E2E Data E2E Tipi', exact: true }).click();
  await page.getByLabel('Date', { exact: true }).fill('2026-12-15');
  await page.getByRole('button', { name: 'Save date', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const fields = await json<CustomField[]>(request, `/projects/${project.id}/fields`);
  const field = (type: CustomField['type']) => fields.find((field) => field.type === type)!;
  await expect
    .poll(async () => (await json<Task>(request, `/tasks/${a.id}`)).values[field('date').id])
    .toBe('2026-12-15');
  const persisted = await json<Task>(request, `/tasks/${a.id}`);
  expect(persisted.values[field('text').id]).toBe('E2E Nota reale');
  expect(persisted.values[field('currency').id]).toBe('12345678901234.12');
  expect(persisted.values[field('checkbox').id]).toBe(true);
  expect(persisted.values[field('select').id]).toBe(field('select').config.options![0].id);
  await page.reload();
  await page.getByRole('button', { name: 'E2E Tipi', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Task details' });
  await expect(drawer.getByRole('button', { name: 'E2E Testo', exact: true })).toContainText(
    'E2E Nota reale'
  );
  await expect(drawer.getByRole('checkbox', { name: 'E2E Checkbox', exact: true })).toBeChecked();
  await expect(drawer.getByRole('combobox', { name: 'E2E Scelta', exact: true })).toHaveAttribute(
    'data-value',
    field('select').config.options![0].id
  );
});

test('M4: bulk failure rolls back filtered rows and keeps selection for retry', async ({
  page,
  request,
}) => {
  const a = await task(request, 'Rollback');
  await openList(page);
  await (await searchInput(page, `Search in ${lists[0].name}`)).fill('Rollback');
  await expect(page.locator('.task-row')).toHaveCount(1);
  await page.getByRole('checkbox', { name: 'Select E2E Rollback', exact: true }).click();
  await page
    .getByRole('toolbar', { name: 'Bulk actions' })
    .getByRole('button', { name: 'Change status', exact: true })
    .click();
  await chooseOption(
    page.getByLabel(`Status for ${lists[0].name}`, { exact: true }),
    lists[0].statuses[1].id
  );
  await page.route(
    '**/api/tasks/bulk',
    (route) =>
      route.fulfill({
        status: 409,
        json: { errorCode: 'STATUS_AMBIGUOUS_FOR_SELECTION', message: 'Status mapping required' },
      }),
    { times: 1 }
  );
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
    'Choose a status for each list'
  );
  expect((await json<Task>(request, `/tasks/${a.id}`)).statusId).toBe(lists[0].statuses[0].id);
  await expect(
    page.locator(`tbody[data-status-id="${lists[0].statuses[0].id}"] tr[data-task-id="${a.id}"]`)
  ).toHaveCount(1);
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect
    .poll(async () => (await json<Task>(request, `/tasks/${a.id}`)).statusId)
    .toBe(lists[0].statuses[1].id);
  await expect(
    page.locator(`tbody[data-status-id="${lists[0].statuses[1].id}"] tr[data-task-id="${a.id}"]`)
  ).toHaveCount(1);
});

test('M4: filtered drag uses visible anchors and preserves hidden rows in cache', async ({
  page,
  request,
}) => {
  const first = await task(request, 'Visible first');
  const hidden = await task(request, 'Hidden middle');
  const last = await task(request, 'Visible last');
  await openList(page);
  await (await searchInput(page, `Search in ${lists[0].name}`)).fill('Visible');
  await expect(page.locator('.task-row')).toHaveCount(2);
  const handle = page.getByRole('button', { name: 'Drag E2E Visible last', exact: true });
  await handle.focus();
  await handle.press('Space', { delay: 50 });
  await expect(handle).toHaveAttribute('aria-pressed', 'true');
  await handle.press('ArrowUp');
  await expect(page.locator('[id^="DndLiveRegion"]')).toContainText(
    `over droppable area ${first.id}`
  );
  await handle.press('Space', { delay: 50 });
  await expect(page.locator('.task-row').first()).toContainText('E2E Visible last');
  await expect
    .poll(async () => (await query(request)).tasks.map((task) => task.id))
    .toEqual([last.id, first.id, hidden.id]);
  await control(page, 'Reset view');
  await expect(page.locator('.task-row')).toHaveCount(3);
  await expect(page.locator('.task-row').first()).toContainText('E2E Visible last');
  await expect(page.locator(`tr[data-task-id="${hidden.id}"]`)).toContainText('E2E Hidden middle');
});

test('M4 review: selection follows filtered rows and archived lists, Shift follows displayed groups', async ({
  page,
  request,
}) => {
  await task(request, 'First');
  await task(request, 'Last group', lists[0], { statusId: lists[0].statuses[1].id });
  await task(request, 'Middle');
  await task(request, 'Other list', lists[1]);
  await openList(page);
  await page.getByRole('checkbox', { name: 'Select E2E First', exact: true }).click();
  await page
    .getByRole('checkbox', { name: 'Select E2E Last group', exact: true })
    .click({ modifiers: ['Shift'] });
  await expect(page.getByRole('toolbar', { name: 'Bulk actions' })).toContainText('3 selected');
  await (await searchInput(page, `Search in ${lists[0].name}`)).fill('Middle');
  await expect(page.locator('.task-row')).toHaveCount(1);
  await expect(page.getByRole('toolbar', { name: 'Bulk actions' })).toContainText('1 selected');
  await control(page, 'Reset view');
  await expect(page.locator('.task-row')).toHaveCount(3);
  await page.getByRole('checkbox', { name: 'Select E2E First', exact: true }).click();
  await page
    .getByRole('toolbar', { name: 'Bulk actions' })
    .getByRole('button', { name: 'Deselect', exact: true })
    .click();
  await page
    .getByRole('checkbox', { name: 'Select E2E Last group', exact: true })
    .click({ modifiers: ['Shift'] });
  await expect(page.getByRole('toolbar', { name: 'Bulk actions' })).toContainText('1 selected');
  await page.goto(`/projects/${project.id}`);
  await page.getByRole('checkbox', { name: 'Select E2E Other list', exact: true }).click();
  expect((await request.post(`/api/lists/${lists[1].id}/archive`)).ok()).toBeTruthy();
  // Field creation refreshes the shared project lists after an archive in another tab.
  await control(page, 'Fields');
  await page.getByRole('button', { name: 'New field', exact: true }).click();
  await page.getByLabel('Field name', { exact: true }).fill('E2E Refresh lists');
  await page.getByRole('button', { name: 'Save field', exact: true }).click();
  await expect(
    page.getByRole('dialog').getByText('E2E Refresh lists', { exact: true })
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('toolbar', { name: 'Bulk actions' })).toHaveCount(0);
});

test('M4 review: malformed URL filters and inherited sort names cannot break the list', async ({
  page,
  request,
}) => {
  await task(request, 'URL');
  const params = new URLSearchParams({
    views: JSON.stringify({
      [lists[0].id]: {
        search: 'E2E',
        statusIds: ['invalid'],
        tagIds: [false],
        dueFrom: '2026-02-30',
        dueTo: 'tomorrow',
        sort: [
          { column: 'constructor', direction: 'asc' },
          { column: {}, direction: 'desc' },
        ],
        fieldFilters: [
          { fieldId: 'invalid', op: 'eq', value: '1' },
          { fieldId: crypto.randomUUID(), op: 'eq' },
        ],
      },
    }),
  });
  const response = page.waitForResponse((response) =>
    response.url().endsWith(`/lists/${lists[0].id}/tasks/query`)
  );
  await page.goto(`/projects/${project.id}/lists/${lists[0].id}?${params}`);
  expect((await response).ok()).toBeTruthy();
  await expect(page.locator('.task-row')).toHaveCount(1);
  await page.getByRole('button', { name: 'Sort Task', exact: true }).click();
  await expect(page.locator('.task-row')).toHaveCount(1);
});

test('M4 review: deleting a filtered and sorted field recovers the view and formula insertion follows the cursor', async ({
  page,
  request,
}) => {
  const field = await json<CustomField>(request, `/projects/${project.id}/fields`, {
    name: 'E2E Input',
    type: 'number',
    visibleInListId: lists[0].id,
  });
  await task(request, 'Field deletion', lists[0], { values: { [field.id]: '2' } });
  const params = new URLSearchParams({
    views: JSON.stringify({
      [lists[0].id]: {
        fieldFilters: [{ fieldId: field.id, op: 'eq', value: '2' }],
        sort: [{ column: field.id, direction: 'asc' }],
      },
    }),
  });
  await page.goto(`/projects/${project.id}/lists/${lists[0].id}?${params}`);
  await expect(page.locator('.task-row')).toHaveCount(1);
  await control(page, 'Fields');
  await page.getByRole('button', { name: 'New field', exact: true }).click();
  await page.getByLabel('Field name', { exact: true }).fill('E2E Cursor');
  await chooseOption(page.getByLabel('Field type', { exact: true }), 'formula');
  const editor = page.getByLabel('Formula', { exact: true });
  await editor.fill('2 + 3');
  await editor.press('Home');
  await page.getByRole('option', { name: `E2E Input · {${field.key}}`, exact: true }).click();
  await expect(editor).toHaveValue(`{${field.key}}2 + 3`);
  await page.keyboard.press('Escape');
  await control(page, 'Fields');
  await page.getByRole('button', { name: 'Delete field E2E Input', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm field deletion', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Delete field E2E Input', exact: true })
  ).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.task-row')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Sort E2E Input', exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.task-row')).toHaveCount(1);
});

test('M4 review: a failed drawer edit restarts a cancelled initial filtered query', async ({
  page,
  request,
}) => {
  const a = await task(request, 'Pending filter');
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let hasDelayed = false;
  await page.route(`**/api/lists/${lists[0].id}/tasks/query`, async (route) => {
    const body = route.request().postDataJSON() as { search?: string };
    if (body.search && !hasDelayed) {
      hasDelayed = true;
      await gate;
    }
    await route.continue().catch(() => {});
  });
  const params = new URLSearchParams({
    task: a.id,
    views: JSON.stringify({ [lists[0].id]: { search: 'Pending' } }),
  });
  try {
    await page.goto(`/projects/${project.id}/lists/${lists[0].id}?${params}`);
    const drawer = page.getByRole('dialog', { name: 'Task details' });
    await expect(drawer).toBeVisible();
    await page.route(
      `**/api/tasks/${a.id}`,
      (route) =>
        route.fulfill({
          status: 409,
          json: { errorCode: 'E2E_EDIT_FAILURE', message: 'E2E failed edit' },
        }),
      { times: 1 }
    );
    await drawer.getByRole('button', { name: 'Task title', exact: true }).click();
    const input = drawer.getByRole('textbox', { name: 'Task title', exact: true });
    await input.fill('E2E Failed edit');
    await input.press('Enter');
    await expect(drawer.getByRole('alert')).toContainText('Save failed');
    await input.press('Escape');
    await page.keyboard.press('Escape');
    // The original request stays blocked: only a recovery fetch can populate the table.
    await expect(page.locator('.task-row')).toHaveCount(1);
    await expect(page.locator('.task-row')).toContainText('E2E Pending filter');
  } finally {
    release();
  }
});

test('M4 review: cross-list selection can be consolidated into a source list', async ({
  page,
  request,
}) => {
  const a = await task(request, 'Consolidate A');
  const b = await task(request, 'Consolidate B', lists[1]);
  await page.goto(`/projects/${project.id}`);
  await page.getByRole('checkbox', { name: 'Select E2E Consolidate A', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Select E2E Consolidate B', exact: true }).click();
  await bulk(page, 'Move', async () => {
    await chooseOption(page.getByLabel('Destination list', { exact: true }), lists[1].id);
    await chooseOption(
      page.getByLabel('Destination status', { exact: true }),
      lists[1].statuses[1].id
    );
  });
  await expect.poll(async () => (await query(request)).total).toBe(0);
  const moved = await query(request, lists[1]);
  expect(moved.tasks.map((task) => task.id).sort()).toEqual([a.id, b.id].sort());
  expect(moved.tasks.every((task) => task.statusId === lists[1].statuses[1].id)).toBeTruthy();
});
