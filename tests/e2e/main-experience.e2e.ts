import { test, expect, chooseOption, control, closeView, addTaskInput } from './ui';
import { request as playwrightRequest, type APIRequestContext, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import type {
  CustomField,
  Project,
  Tag,
  Task,
  TaskList,
  TaskQueryResult,
} from '../../frontend/src/lib/types';

async function json<T>(request: APIRequestContext, path: string, data?: unknown): Promise<T> {
  const response =
    data === undefined
      ? await request.get(`/api${path}`)
      : await request.post(`/api${path}`, { data });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json() as Promise<T>;
}
let cleanupProjectId: string | undefined;
let cleanupListId: string | undefined;
const extraCleanupListIds: string[] = [];
test.afterEach(async () => {
  const cleanup = await playwrightRequest.newContext({
    baseURL: `http://127.0.0.1:${process.env.PT_E2E_PORT ?? '4300'}`,
  });
  try {
    for (const id of [...(cleanupListId ? [cleanupListId] : []), ...extraCleanupListIds])
      expect((await cleanup.post(`/api/lists/${id}/archive`)).ok()).toBeTruthy();
    if (cleanupProjectId) {
      expect((await cleanup.post(`/api/projects/${cleanupProjectId}/archive`)).ok()).toBeTruthy();
      expect(
        (await json<Project>(cleanup, `/projects/${cleanupProjectId}`)).archivedAt
      ).not.toBeNull();
    }
    console.log(`E2E cleanup: project ${cleanupProjectId} and list ${cleanupListId} archived`);
  } finally {
    cleanupProjectId = undefined;
    cleanupListId = undefined;
    extraCleanupListIds.length = 0;
    await cleanup.dispose();
  }
});
async function saved(page: Page) {
  await expect(page.locator('.task-table input[aria-invalid]')).toHaveCount(0);
  await expect(
    page.getByRole('toolbar', { name: 'View controls' }).getByRole('status')
  ).toHaveCount(0);
}
async function drag(page: Page, from: string, to: string) {
  const source = await page
    .getByRole('button', { name: `Drag ${from}`, exact: true })
    .boundingBox();
  const target = await page.getByRole('button', { name: `Drag ${to}`, exact: true }).boundingBox();
  expect(source).toBeTruthy();
  expect(target).toBeTruthy();
  if (!source || !target) throw new Error('Drag handles unavailable');
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2 + 8, {
    steps: 3,
  });
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 15 });
  await page.mouse.up();
}

test('M2: creation, inline editing, persisted ordering, server totals and themes', async ({
  page,
  request,
}) => {
  const projectName = `E2E M2 ${Date.now()}`;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(projectName);
  const createdProject = page.waitForResponse(
    (r) => r.url().endsWith('/api/projects') && r.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Create project', exact: true }).last().click();
  const { id: projectId, code } = (await (await createdProject).json()) as Project;
  cleanupProjectId = projectId;
  await expect(page).toHaveURL(`/projects/${code}`);
  await page
    .locator('main')
    .getByRole('button', { name: `Project options ${projectName}`, exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Create list', exact: true }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('E2E Piano operativo');
  const createdList = page.waitForResponse(
    (r) => r.url().endsWith('/api/lists') && r.request().method() === 'POST'
  );
  await page.getByRole('dialog').getByRole('button', { name: 'Create list', exact: true }).click();
  const listId = ((await (await createdList).json()) as TaskList).id;
  cleanupListId = listId;
  await page.getByRole('button', { name: 'List actions', exact: true }).click();
  await page.getByRole('button', { name: 'Rename list', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'List name', exact: true })
    .fill('E2E Attività e consulenze');
  await page.getByRole('textbox', { name: 'List name', exact: true }).press('Enter');
  await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText(
    'E2E Attività e consulenze'
  );
  await control(page, 'List actions');
  await page.getByRole('button', { name: 'Add description', exact: true }).click();
  const editor = page.getByRole('textbox', { name: 'List description', exact: true });
  await editor.fill('E2E Obiettivi del trimestre e note operative.');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit list description' })).toContainText(
    'E2E Obiettivi del trimestre e note operative.'
  );
  await control(page, 'Manage statuses');
  await page.getByRole('textbox', { name: 'New status' }).fill('E2E In corso');
  await page.getByRole('button', { name: 'Create status', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Status name E2E In corso', exact: true })
  ).toBeVisible();
  await page.keyboard.press('Escape');
  const field = await json<CustomField>(request, `/projects/${projectId}/fields`, {
    name: 'E2E Ore',
    type: 'number',
    config: { precision: 2 },
    visibleInListId: listId,
  });
  let list = await json<TaskList>(request, `/lists/${listId}`);
  const numberColumn = list.columns.find((c) => c.fieldId === field.id)!;
  const columnResponse = await request.patch(`/api/lists/${listId}/columns/${numberColumn.id}`, {
    data: { aggregation: 'sum' },
  });
  expect(columnResponse.ok()).toBeTruthy();
  await page.reload();
  const input = await addTaskInput(page, 'E2E In corso');
  await input.fill('E2E Analisi iniziale');
  await input.press('Enter');
  await expect(input).toHaveCount(0);
  await saved(page);
  await expect(
    page.getByRole('button', { name: 'E2E Analisi iniziale', exact: true })
  ).toBeVisible();
  await (await addTaskInput(page, 'E2E In corso')).fill('E2E Verifica finale');
  await input.press('Enter');
  await expect(input).toHaveCount(0);
  await saved(page);
  await expect(
    page.getByRole('button', { name: 'E2E Verifica finale', exact: true })
  ).toBeVisible();
  await page.getByRole('button', { name: 'Edit title E2E Analisi iniziale', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Title E2E Analisi iniziale', exact: true })
    .fill('E2E Analisi dei requisiti');
  await page
    .getByRole('textbox', { name: 'Title E2E Analisi iniziale', exact: true })
    .press('Enter');
  await saved(page);
  await page.getByRole('button', { name: 'Due E2E Analisi dei requisiti', exact: true }).click();
  await page.getByRole('textbox', { name: 'Date', exact: true }).fill('2026-11-15');
  await page.getByRole('button', { name: 'Save date', exact: true }).click();
  await saved(page);
  await page
    .getByRole('button', { name: 'E2E Ore E2E Analisi dei requisiti', exact: true })
    .click();
  await page
    .getByRole('textbox', { name: 'E2E Ore E2E Analisi dei requisiti', exact: true })
    .fill('12.25');
  await page
    .getByRole('textbox', { name: 'E2E Ore E2E Analisi dei requisiti', exact: true })
    .press('Enter');
  await saved(page);
  await page.getByRole('button', { name: 'E2E Ore E2E Verifica finale', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'E2E Ore E2E Verifica finale', exact: true })
    .fill('3.10');
  await page
    .getByRole('textbox', { name: 'E2E Ore E2E Verifica finale', exact: true })
    .press('Enter');
  await saved(page);
  const query = await json<TaskQueryResult>(request, `/lists/${listId}/tasks/query`, {});
  expect(query.aggregates.total[numberColumn.id]).toBe('15.35');
  await expect(
    page.getByTestId('list-totals').locator(`[data-aggregate-column="${numberColumn.id}"]`)
  ).toHaveText('15.35');
  const task = query.tasks.find((t) => t.title === 'E2E Analisi dei requisiti')!;
  expect(task.dueDate).toBe('2026-11-15');
  expect(task.values[field.id]).toBe('12.25');
  const moved = page.waitForResponse(
    (r) => r.url().endsWith('/move') && r.request().method() === 'POST'
  );
  await drag(page, 'E2E Verifica finale', 'E2E Analisi dei requisiti');
  expect((await moved).ok()).toBeTruthy();
  await saved(page);
  await page.reload();
  await saved(page);
  const inProgress = (await json<TaskList>(request, `/lists/${listId}`)).statuses.find(
    (s) => s.name === 'E2E In corso'
  )!;
  const taskRows = page.locator(`tbody[data-status-id="${inProgress.id}"] tr[data-task-id]`);
  await expect(taskRows.first()).toContainText('E2E Verifica finale');
  expect(
    (await json<TaskQueryResult>(request, `/lists/${listId}/tasks/query`, {})).tasks
      .filter((t) => t.statusId === inProgress.id)
      .map((t) => t.title)
  ).toEqual(['E2E Verifica finale', 'E2E Analisi dei requisiti']);
  await expect(
    page.getByRole('button', { name: 'Due E2E Analisi dei requisiti', exact: true })
  ).toContainText('15 Nov 2026');
  await page.getByRole('button', { name: 'E2E Analisi dei requisiti', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`task=${task.code}`));
  await expect(page.getByRole('dialog', { name: 'Task details' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await mkdir('/tmp/codex-delegate', { recursive: true });
  for (const [theme, title] of [
    ['light', 'Light'],
    ['dark', 'Dark'],
  ]) {
    await control(page, 'Theme');
    await page.getByRole('menuitemradio', { name: title, exact: true }).click();
    await expect(page.locator('html')).toHaveClass(new RegExp(theme));
    await page.reload();
    await saved(page);
    await expect(page.locator('html')).toHaveClass(new RegExp(theme));
    await page.screenshot({
      path: `/tmp/codex-delegate/pt-m2-${theme}.png`,
      fullPage: true,
      animations: 'disabled',
    });
  }
  list = await json<TaskList>(request, `/lists/${listId}`);
  expect(list.name).toBe('E2E Attività e consulenze');
  expect(list.description).toContain('E2E Obiettivi del trimestre');
  expect(errors).toEqual([]);
});

async function fixture(request: APIRequestContext, suffix: string) {
  const project = await json<Project>(request, '/projects', {
    name: `E2E ${suffix} ${Date.now()}`,
  });
  cleanupProjectId = project.id;
  const list = await json<TaskList>(request, '/lists', {
    projectId: project.id,
    name: 'E2E Configurazione',
  });
  cleanupListId = list.id;
  return { project, list, url: `/projects/${project.id}/lists/${list.id}` };
}

test('M2: status rules, column preferences, currency validation and rollback', async ({
  page,
  request,
}) => {
  const { project, list, url } = await fixture(request, 'configuration');
  const active = list.statuses[0];
  const completed = list.statuses[1];
  const field = await json<CustomField>(request, `/projects/${project.id}/fields`, {
    name: 'E2E Importo',
    type: 'currency',
    config: { currency: 'EUR', precision: 2 },
    visibleInListId: list.id,
  });
  const task = await json<Task>(request, '/tasks', {
    listId: list.id,
    statusId: active.id,
    title: 'E2E Consulenza',
    values: { [field.id]: '12345678901234.12' },
  });
  const tag = await json<Tag>(request, `/projects/${project.id}/tags`, {
    name: 'E2E Consulenza',
    color: 'blue',
  });
  await json<Task>(request, `/tasks/${task.id}/tags`, { add: [tag.id] });
  await page.goto(url);
  await expect(
    page
      .locator(`tr[data-task-id="${task.id}"]`)
      .locator('.inline-tags .tag-pill:not([aria-hidden] *)')
  ).toBeVisible();
  await expect(page.locator(`tr[data-task-id="${task.id}"]`)).toContainText(
    '12,345,678,901,234.12'
  );
  await control(page, 'Manage statuses');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Status name To do', exact: true }).click();
  await dialog
    .getByRole('textbox', { name: 'Status name To do', exact: true })
    .fill('E2E In attesa');
  await dialog.getByRole('textbox', { name: 'Status name To do', exact: true }).press('Enter');
  await expect(
    dialog.getByRole('button', { name: 'Status name E2E In attesa', exact: true })
  ).toBeVisible();
  await chooseOption(
    dialog.getByRole('combobox', { name: 'Color E2E In attesa', exact: true }),
    'violet'
  );
  await chooseOption(
    dialog.getByRole('combobox', { name: 'Category E2E In attesa', exact: true }),
    'completed'
  );
  await expect
    .poll(async () => (await json<Task>(request, `/tasks/${task.id}`)).completedAt)
    .not.toBeNull();
  await dialog.getByRole('button', { name: 'Move down E2E In attesa', exact: true }).click();
  await expect
    .poll(async () =>
      (await json<TaskList>(request, `/lists/${list.id}`)).statuses.map((s) => s.name)
    )
    .toEqual(['Done', 'E2E In attesa']);
  const configured = await json<TaskList>(request, `/lists/${list.id}`);
  expect(configured.statuses[1]).toMatchObject({ color: 'violet', category: 'completed' });
  await dialog.getByRole('button', { name: 'Delete status E2E In attesa', exact: true }).click();
  await dialog.getByRole('button', { name: 'Confirm deletion', exact: true }).click();
  await expect(page.getByText('STATUS_REPLACEMENT_REQUIRED', { exact: true })).toBeVisible();
  await chooseOption(dialog.getByRole('combobox', { name: 'Replacement status' }), completed.id);
  await dialog.getByRole('button', { name: 'Confirm deletion', exact: true }).click();
  await expect(
    dialog.getByRole('button', { name: 'Delete status Done', exact: true })
  ).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect
    .poll(async () => (await json<Task>(request, `/tasks/${task.id}`)).statusId)
    .toBe(completed.id);

  await control(page, 'Columns');
  await expect(page.getByRole('checkbox', { name: 'Tags', exact: true })).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Start', exact: true })).toBeChecked();
  await page.keyboard.press('Escape');
  await closeView(page);
  const targetWidth = Math.min(
    1200,
    Math.round(
      (await page.getByRole('columnheader', { name: 'Task', exact: true }).boundingBox())!.width
    ) + 20
  );
  await page.getByRole('separator', { name: 'Resize Task', exact: true }).press('ArrowRight');
  await expect
    .poll(
      async () =>
        (await json<TaskList>(request, `/lists/${list.id}`)).columns.find(
          (c) => c.builtin === 'title'
        )?.width
    )
    .toBe(targetWidth);
  const resizeHandle = await page
    .getByRole('separator', { name: 'Resize Task', exact: true })
    .boundingBox();
  if (!resizeHandle) throw new Error('Resize handle unavailable');
  await page.mouse.move(resizeHandle.x + resizeHandle.width / 2, resizeHandle.y + 10);
  await page.mouse.down();
  await page.mouse.move(resizeHandle.x + resizeHandle.width / 2 + 40, resizeHandle.y + 10, {
    steps: 6,
  });
  await page.mouse.up();
  await expect
    .poll(
      async () =>
        (await json<TaskList>(request, `/lists/${list.id}`)).columns.find(
          (c) => c.builtin === 'title'
        )?.width
    )
    .toBe(targetWidth + 40);
  await page.getByRole('button', { name: 'Start E2E Consulenza', exact: true }).click();
  await page.getByRole('textbox', { name: 'Date', exact: true }).fill('2026-10-01');
  await page.getByRole('button', { name: 'Save date', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Start E2E Consulenza', exact: true })
  ).toContainText('1 Oct 2026');
  await page.getByRole('button', { name: 'E2E Importo E2E Consulenza', exact: true }).click();
  const numeric = page.getByRole('textbox', { name: 'E2E Importo E2E Consulenza', exact: true });
  await numeric.fill('Infinity');
  await numeric.press('Enter');
  await expect(numeric).toHaveAttribute('aria-invalid', 'true');
  await numeric.press('Escape');
  expect((await json<Task>(request, `/tasks/${task.id}`)).values[field.id]).toBe(
    '12345678901234.12'
  );

  await page.route(
    `**/api/tasks/${task.id}`,
    async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          errorCode: 'E2E_WRITE_CONFLICT',
          message: 'Conflitto durante il salvataggio',
        }),
      });
    },
    { times: 1 }
  );
  await page.getByRole('button', { name: 'E2E Importo E2E Consulenza', exact: true }).click();
  await numeric.fill('50.25');
  await numeric.press('Enter');
  await expect(page.getByText('E2E_WRITE_CONFLICT', { exact: true })).toBeVisible();
  await expect(numeric).toBeEnabled();
  await expect(numeric).toHaveValue('50.25');
  expect((await json<Task>(request, `/tasks/${task.id}`)).values[field.id]).toBe(
    '12345678901234.12'
  );
  await numeric.press('Enter');
  await saved(page);
  expect((await json<Task>(request, `/tasks/${task.id}`)).values[field.id]).toBe('50.25');
  await page.getByRole('button', { name: 'Group Done', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Group Done', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false'
  );
  await expect
    .poll(
      async () => (await json<TaskList>(request, `/lists/${list.id}`)).viewConfig.collapsedStatusIds
    )
    .toContain(completed.id);
  await page.reload();
  await expect(page.getByRole('columnheader', { name: /^Tag/ })).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: /^Start/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Group Done', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false'
  );
  await page.getByRole('button', { name: 'Group Done', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'E2E Importo E2E Consulenza', exact: true })
  ).toBeVisible();
  await page.getByRole('button', { name: 'Status E2E Consulenza', exact: true }).click();
  await page.getByRole('menuitem', { name: completed.name, exact: true }).click();
});

test('M2: stacked lists, sidebar persistence, cross-status drag and archiving', async ({
  page,
  request,
}) => {
  const { project, list, url } = await fixture(request, 'navigation');
  const secondList = await json<TaskList>(request, '/lists', {
    projectId: project.id,
    name: 'E2E Seconda lista',
  });
  extraCleanupListIds.push(secondList.id);
  const firstTask = await json<Task>(request, '/tasks', {
    listId: list.id,
    title: 'E2E Da spostare',
    statusId: list.statuses[0].id,
  });
  await json<Task>(request, '/tasks', {
    listId: list.id,
    title: 'E2E Già completato',
    statusId: list.statuses[1].id,
  });
  await page.goto(`/projects/${project.id}`);
  await expect(
    page.getByRole('region', { name: 'List E2E Configurazione', exact: true })
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'List E2E Seconda lista', exact: true })
  ).toBeVisible();
  await page
    .locator('main')
    .getByRole('button', { name: `Project options ${project.name}`, exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Rename project', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Project name', exact: true })
    .fill(`${project.name} rinominato`);
  await page.getByRole('textbox', { name: 'Project name', exact: true }).press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${project.name} rinominato`);
  await page
    .getByRole('button', { name: `Expand ${project.name} rinominato`, exact: true })
    .click();
  await page.reload();
  await expect(
    page.getByRole('button', { name: `Expand ${project.name} rinominato`, exact: true })
  ).toHaveAttribute('aria-expanded', 'false');
  await page.goto(url);
  await saved(page);
  const moved = page.waitForResponse(
    (r) => r.url().endsWith(`/tasks/${firstTask.id}/move`) && r.request().method() === 'POST'
  );
  await drag(page, 'E2E Da spostare', 'E2E Già completato');
  expect((await moved).ok()).toBeTruthy();
  await saved(page);
  await page.reload();
  await expect(
    page.locator(
      `tbody[data-status-id="${list.statuses[1].id}"] tr[data-task-id="${firstTask.id}"]`
    )
  ).toContainText('E2E Da spostare');
  expect((await json<Task>(request, `/tasks/${firstTask.id}`)).statusId).toBe(list.statuses[1].id);
  await page.getByRole('button', { name: 'Status E2E Da spostare', exact: true }).click();
  await page.getByRole('menuitem', { name: list.statuses[0].name, exact: true }).click();
  await expect
    .poll(async () => (await json<Task>(request, `/tasks/${firstTask.id}`)).statusId)
    .toBe(list.statuses[0].id);
  await control(page, 'Archive list E2E Configurazione');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page).toHaveURL('/');
  expect((await json<TaskList>(request, `/lists/${list.id}`)).archivedAt).not.toBeNull();
  await page
    .getByRole('button', { name: `Project options ${project.name} rinominato`, exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Archive project', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(
    page.getByRole('link', { name: `${project.name} rinominato`, exact: true })
  ).toHaveCount(0);
  await expect
    .poll(async () => (await json<Project>(request, `/projects/${project.id}`)).archivedAt)
    .not.toBeNull();
});
