import { test, expect, chooseOption, control, editDescription } from './ui';
import { type APIRequestContext } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
import type {
  Project,
  TaskList,
  TaskDetail,
  TaskAttachment,
  TaskComment,
} from '../../frontend/src/lib/types';

async function json<T>(request: APIRequestContext, path: string, data?: unknown): Promise<T> {
  const response =
    data === undefined
      ? await request.get(`/api${path}`)
      : await request.post(`/api${path}`, { data });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json() as Promise<T>;
}
test.use({ actionTimeout: 15_000 });
let projectId: string | undefined;
test.afterEach(async ({ request }) => {
  if (projectId) {
    expect((await request.post(`/api/projects/${projectId}/archive`)).ok()).toBeTruthy();
    projectId = undefined;
  }
});
async function fixture(request: APIRequestContext) {
  const project = await json<Project>(request, '/projects', { name: `E2E M3 ${Date.now()}` });
  projectId = project.id;
  const list = await json<TaskList>(request, '/lists', {
    projectId: project.id,
    name: 'E2E Task completi',
  });
  const task = await json<TaskDetail>(request, '/tasks', {
    listId: list.id,
    title: 'E2E Piano di rilascio',
    startDate: '2026-10-27',
    dueDate: '2026-11-20',
  });
  return { project, list, task, url: `/projects/${project.code}/lists/${list.id}` };
}
test('M3: drawer URL, full page, rich description, tags, comments, attachments and duplication', async ({
  page,
  request,
}) => {
  const { list, task, url } = await fixture(request);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('theme', 'light'));
  await page.goto(url);
  await page.getByRole('button', { name: task.title, exact: true }).click();
  await expect(page).toHaveURL(`${url}?task=${task.code}`);
  const drawer = page.getByRole('dialog', { name: 'Task details' });
  await expect(drawer).toBeVisible();
  const editor = await editDescription(drawer);
  await editor.fill('E2E Descrizione persistente con obiettivi e scadenze.');
  await editor.press('ControlOrMeta+a');
  await editDescription(drawer);
  await drawer
    .getByRole('toolbar', { name: 'Formatting Task description' })
    .getByRole('button', { name: 'Bold', exact: true })
    .click();
  await expect(drawer.getByText('Description saved', { exact: true })).toBeVisible();
  expect((await json<TaskDetail>(request, `/tasks/${task.id}`)).description).toContain('<strong>');
  await page.reload();
  await editDescription(drawer);
  await expect(editor).toContainText('E2E Descrizione persistente');
  await drawer.getByRole('button', { name: `Tags ${task.title}`, exact: true }).click();
  await page.getByRole('combobox', { name: 'Search or create tags' }).fill('E2E Priorità');
  await page.getByRole('combobox', { name: 'Search or create tags' }).press('Enter');
  await expect(
    page.getByRole('button', { name: 'Remove tag E2E Priorità', exact: true })
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await drawer.getByRole('textbox', { name: 'Write a comment', exact: true }).focus();
  const comment = drawer.getByRole('textbox', { name: 'New comment', exact: true });
  await comment.fill('E2E Commento originale');
  await drawer.getByRole('button', { name: 'Send comment', exact: true }).click();
  await expect(drawer.locator('[data-comment-id]')).toContainText('E2E Commento originale');
  await drawer.getByRole('button', { name: 'Edit comment', exact: true }).click();
  await drawer
    .getByRole('textbox', { name: 'Edit comment', exact: true })
    .fill('E2E Commento aggiornato');
  await drawer.getByRole('button', { name: 'Save comment', exact: true }).click();
  await expect(drawer.locator('[data-comment-id]')).toContainText('E2E Commento aggiornato');
  await page.reload();
  await expect(drawer.locator('[data-comment-id]')).toContainText('E2E Commento aggiornato');
  const fileData = Buffer.from('E2E allegato persistente\n');
  await drawer
    .getByLabel('Upload attachments', { exact: true })
    .setInputFiles({ name: 'E2E specifica.txt', mimeType: 'text/plain', buffer: fileData });
  const downloadLink = drawer.getByRole('link', {
    name: 'Download E2E specifica.txt',
    exact: true,
  });
  await expect(downloadLink).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await downloadLink.click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe('E2E specifica.txt');
  const downloadPath = await download.path();
  expect(await readFile(downloadPath!)).toEqual(fileData);
  await drawer.getByRole('button', { name: 'Open full page' }).click();
  await expect(page).toHaveURL(`/tasks/${task.code}`);
  await editDescription(page);
  await expect(page.getByRole('textbox', { name: 'Task description' })).toContainText(
    'E2E Descrizione persistente'
  );
  await page.getByRole('button', { name: 'Open in modal' }).click();
  await expect(page).toHaveURL(`${url}?task=${task.code}`);
  // Capture a populated workspace in light mode, including the persisted timeline.
  await page.evaluate(() => {
    document.documentElement.classList.remove('dark');
    document.documentElement.classList.add('light');
  });
  await mkdir('/tmp/codex-delegate', { recursive: true });
  await drawer.evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.screenshot({ path: '/tmp/codex-delegate/pt-m3-drawer.png', animations: 'disabled' });
  await drawer.getByRole('button', { name: 'Duplicate task', exact: true }).click();
  await expect(page).not.toHaveURL(`${url}?task=${task.code}`);
  const copyCode = new URL(page.url()).searchParams.get('task')!;
  const copy = await json<TaskDetail>(request, `/tasks/${copyCode}`);
  expect(copy.description).toContain('E2E Descrizione persistente');
  expect(copy.tagIds).toHaveLength(1);
  expect(copy.startDate).toBe(task.startDate);
  expect(copy.dueDate).toBe(task.dueDate);
  expect(copy.listId).toBe(list.id);
  expect(await json<TaskComment[]>(request, `/tasks/${copy.id}/comments`)).toEqual([]);
  expect(await json<TaskAttachment[]>(request, `/tasks/${copy.id}/attachments`)).toEqual([]);
  await page.goto(`${url}?task=${task.id}`);
  await expect(drawer.getByRole('button', { name: 'Task title', exact: true })).toHaveText(
    task.title
  );
  await drawer.getByRole('button', { name: 'Delete comment', exact: true }).click();
  await drawer.getByRole('button', { name: 'Confirm comment deletion', exact: true }).click();
  await expect(drawer.locator('[data-comment-id]')).toHaveCount(0);
  await drawer.getByRole('button', { name: 'Delete attachment E2E specifica.txt' }).click();
  await drawer.getByRole('button', { name: 'Confirm attachment deletion', exact: true }).click();
  await expect(downloadLink).toHaveCount(0);
  await expect(drawer.getByText(/removed an attachment/)).toBeVisible();
  await drawer.getByRole('button', { name: `Tags ${task.title}`, exact: true }).click();
  await page.getByRole('button', { name: 'Remove tag E2E Priorità' }).click();
  await expect(page.getByRole('button', { name: 'Remove tag E2E Priorità' })).toHaveCount(0);
  await page.reload();
  expect(await json<TaskComment[]>(request, `/tasks/${task.id}/comments`)).toEqual([]);
  expect(await json<TaskAttachment[]>(request, `/tasks/${task.id}/attachments`)).toEqual([]);
  expect(errors).toEqual([]);
});

test('M3: description flush, failed draft recovery, editable table tags and row duplication', async ({
  page,
  request,
}) => {
  const { task, url } = await fixture(request);
  await page.goto(`${url}?task=${task.id}`);
  const drawer = page.getByRole('dialog', { name: 'Task details' });
  const editor = await editDescription(drawer);
  await editor.fill('E2E Flush alla chiusura');
  await drawer.getByRole('button', { name: 'Close', exact: true }).click();
  await expect
    .poll(async () => (await json<TaskDetail>(request, `/tasks/${task.id}`)).description)
    .toContain('E2E Flush alla chiusura');
  await page.getByRole('button', { name: `Tags ${task.title}`, exact: true }).click();
  await page.getByRole('combobox', { name: 'Search or create tags' }).fill('E2E Tag dalla tabella');
  await page.getByRole('combobox', { name: 'Search or create tags' }).press('Enter');
  await expect(
    page.getByRole('option', { name: 'E2E Tag dalla tabella', exact: true })
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: task.title, exact: true }).click();
  await editDescription(drawer);
  await expect(editor).toContainText('E2E Flush alla chiusura');
  await page.route(`**/api/tasks/${task.id}`, async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ errorCode: 'E2E_SAVE_FAILED', message: 'E2E Save failed' }),
    });
  });
  await editDescription(drawer);
  await editor.fill('E2E Bozza da recuperare');
  await expect(drawer.getByRole('button', { name: 'Retry description' })).toBeVisible();
  await drawer.getByRole('button', { name: 'Open full page' }).click();
  await editDescription(page);
  await expect(page.getByRole('textbox', { name: 'Task description' })).toContainText(
    'E2E Bozza da recuperare'
  );
  await page.unroute(`**/api/tasks/${task.id}`);
  await page.getByRole('button', { name: 'Retry description' }).click();
  await expect(page.getByText('Description saved', { exact: true })).toBeVisible();
  await page.reload();
  await editDescription(page);
  await expect(page.getByRole('textbox', { name: 'Task description' })).toContainText(
    'E2E Bozza da recuperare'
  );
  await page.goto(url);
  await page.getByRole('button', { name: `Actions ${task.title}`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Duplicate task', exact: true }).click();
  await expect(drawer).toBeVisible();
  expect(new URL(page.url()).searchParams.get('task')).not.toBe(task.code);
});

test('M3: task properties, rich nodes, drag-and-drop uploads and copied custom values', async ({
  page,
  request,
}) => {
  const { project, list, task, url } = await fixture(request);
  const field = await json<{ id: string }>(request, `/projects/${project.id}/fields`, {
    name: 'E2E Ore',
    key: 'e2e_hours',
    type: 'number',
    config: { precision: 2 },
    visibleInListId: list.id,
  });
  const formula = await json<{ id: string }>(request, `/projects/${project.id}/fields`, {
    name: 'E2E Doppio',
    key: 'e2e_double',
    type: 'formula',
    formula: '{e2e_hours} * 2',
    config: { precision: 2 },
    visibleInListId: list.id,
  });
  await page.goto(`${url}?task=${task.code}`);
  const drawer = page.getByRole('dialog', { name: 'Task details' });
  await drawer.getByRole('button', { name: 'Task title', exact: true }).click();
  await drawer
    .getByRole('textbox', { name: 'Task title', exact: true })
    .fill('E2E Rilascio completo');
  await drawer.getByRole('textbox', { name: 'Task title', exact: true }).press('Enter');
  await drawer.getByRole('button', { name: 'Status E2E Rilascio completo', exact: true }).click();
  await page.getByRole('menuitem', { name: list.statuses[1].name, exact: true }).click();
  await drawer.getByRole('button', { name: 'Task due', exact: true }).click();
  await page.getByRole('textbox', { name: 'Date', exact: true }).fill('2026-12-10');
  await page.getByRole('button', { name: 'Save date', exact: true }).click();
  await drawer.getByRole('button', { name: /Show \d+ empty fields?/ }).click();
  await drawer.getByRole('button', { name: 'E2E Ore E2E Rilascio completo', exact: true }).click();
  await drawer
    .getByRole('textbox', { name: 'E2E Ore E2E Rilascio completo', exact: true })
    .fill('7.25');
  await drawer
    .getByRole('textbox', { name: 'E2E Ore E2E Rilascio completo', exact: true })
    .press('Enter');
  await expect
    .poll(async () => (await json<TaskDetail>(request, `/tasks/${task.id}`)).values[formula.id])
    .toBe('14.5');
  const editor = await editDescription(drawer);
  const toolbar = drawer.getByRole('toolbar', { name: 'Formatting Task description' });
  await editor.fill('E2E Titolo descrizione');
  await chooseOption(toolbar.getByRole('combobox', { name: 'Style Task description' }), '2');
  await expect(drawer.getByText('Description saved', { exact: true })).toBeVisible();
  await page.reload();
  await editDescription(drawer);
  await expect(editor.locator('h2')).toHaveText('E2E Titolo descrizione');
  await editor.fill('E2E Verifica checklist');
  await chooseOption(toolbar.getByRole('combobox', { name: 'Style Task description' }), '0');
  await toolbar.getByRole('button', { name: 'Checklist', exact: true }).click();
  await editDescription(drawer);
  await expect(editor.locator('ul[data-type="taskList"]')).toContainText('E2E Verifica checklist');
  await editor.getByRole('checkbox').check();
  await expect(drawer.getByText('Description saved', { exact: true })).toBeVisible();
  await page.reload();
  await editDescription(drawer);
  await expect(editor.getByRole('checkbox')).toBeChecked();
  await editor.click();
  await editor.press('ControlOrMeta+a');
  await toolbar.getByRole('button', { name: 'Link', exact: true }).click();
  await drawer
    .getByRole('textbox', { name: 'Link address', exact: true })
    .fill('https://example.com/release');
  await drawer.getByRole('button', { name: 'Insert link', exact: true }).click();
  await expect(drawer.getByText('Description saved', { exact: true })).toBeVisible();
  expect((await json<TaskDetail>(request, `/tasks/${task.id}`)).description).toContain(
    'href="https://example.com/release"'
  );
  // Drop actual file bytes through the same browser handler used by a desktop drag.
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(['E2E drop bytes'], 'E2E drop.txt', { type: 'text/plain' }));
    return data;
  });
  await drawer.getByTestId('attachment-dropzone').dispatchEvent('drop', { dataTransfer: transfer });
  await expect(drawer.getByRole('link', { name: 'Download E2E drop.txt' })).toBeVisible();
  await page.reload();
  await editDescription(drawer);
  await expect(editor.locator('ul[data-type="taskList"]')).toContainText('E2E Verifica checklist');
  await drawer.getByRole('button', { name: 'Duplicate task', exact: true }).click();
  await expect(page).not.toHaveURL(`${url}?task=${task.code}`);
  const copy = await json<TaskDetail>(
    request,
    `/tasks/${new URL(page.url()).searchParams.get('task')}`
  );
  expect(copy.values[field.id]).toBe('7.25');
  expect(copy.values[formula.id]).toBe('14.5');
  expect(copy.title).toBe('E2E Rilascio completo');
  expect(copy.statusId).toBe(list.statuses[1].id);
  expect(copy.dueDate).toBe('2026-12-10');
  await page.goto(`${url}?task=${task.id}`);
  await drawer.getByRole('button', { name: 'Delete attachment E2E drop.txt' }).click();
  await drawer.getByRole('button', { name: 'Confirm attachment deletion' }).click();
  await expect(drawer.getByRole('link', { name: 'Download E2E drop.txt' })).toHaveCount(0);
});

test('M3 review: shared statuses, Escape cancellation and tag keyboard selection', async ({
  page,
  request,
}) => {
  const { project, task, url } = await fixture(request);
  const tag = await json<{ id: string }>(request, `/projects/${project.id}/tags`, {
    name: 'E2E Existing tag',
  });
  await page.goto(`${url}?task=${task.id}`);
  const drawer = page.getByRole('dialog', { name: 'Task details' });
  await expect(drawer.getByRole('button', { name: `Status ${task.title}` })).toBeVisible();
  await drawer.getByRole('button', { name: 'Task title', exact: true }).click();
  const title = drawer.getByRole('textbox', { name: 'Task title', exact: true });
  await title.fill('E2E Cancelled title');
  await title.press('Escape');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Task title', exact: true })).toHaveText(
    task.title
  );
  await editDescription(drawer);
  await drawer
    .getByRole('toolbar', { name: 'Formatting Task description' })
    .getByRole('button', { name: 'Link', exact: true })
    .click();
  await drawer.getByRole('textbox', { name: 'Link address' }).press('Escape');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('textbox', { name: 'Link address' })).toHaveCount(0);
  await drawer.getByRole('button', { name: 'Close', exact: true }).click();
  await control(page, 'Manage statuses');
  const settings = page.getByRole('dialog');
  await settings.getByRole('button', { name: 'Status name To do', exact: true }).click();
  const statusName = settings.getByRole('textbox', { name: 'Status name To do', exact: true });
  await statusName.fill('E2E Renamed status');
  await statusName.press('Enter');
  await expect(
    settings.getByRole('button', { name: 'Status name E2E Renamed status', exact: true })
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: task.title, exact: true }).click();
  await expect(drawer.getByRole('button', { name: `Status ${task.title}` })).toHaveText(
    'E2E Renamed status'
  );
  await drawer.getByRole('button', { name: `Tags ${task.title}`, exact: true }).click();
  const search = page.getByRole('combobox', { name: 'Search or create tags' });
  await search.fill('E2E Exist');
  // The default creates a new tag; ArrowDown must select the existing match instead.
  await search.press('ArrowDown');
  await search.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Remove tag E2E Existing tag', exact: true })
  ).toBeVisible();
  expect((await json<TaskDetail>(request, `/tasks/${task.id}`)).tagIds).toEqual([tag.id]);
  expect(await json<unknown[]>(request, `/projects/${project.id}/tags`)).toHaveLength(1);
});

test('M3 review: a stale detail request cannot overwrite a confirmed edit', async ({
  page,
  request,
}) => {
  const { task, url } = await fixture(request);
  await page.clock.install();
  await page.goto(`${url}?task=${task.id}`);
  const drawer = page.getByRole('dialog', { name: 'Task details' });
  await expect(drawer.getByRole('button', { name: 'Task title', exact: true })).toHaveText(
    task.title
  );
  await drawer.getByRole('button', { name: 'Close', exact: true }).click();
  await page.clock.fastForward(61_000);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started!: () => void;
  const start = new Promise<void>((resolve) => {
    started = resolve;
  });
  await page.route(`**/api/tasks/${task.id}`, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    started();
    await gate;
    await route.fulfill({ json: task }).catch(() => {});
  });
  await page.getByRole('button', { name: task.title, exact: true }).click();
  await start;
  await drawer.getByRole('button', { name: 'Task title', exact: true }).click();
  const title = drawer.getByRole('textbox', { name: 'Task title', exact: true });
  await title.fill('E2E Confirmed title');
  await title.press('Enter');
  await expect(drawer.getByRole('button', { name: 'Task title', exact: true })).toHaveText(
    'E2E Confirmed title'
  );
  release();
  await page.unroute(`**/api/tasks/${task.id}`);
  await expect(drawer.getByRole('button', { name: 'Task title', exact: true })).toHaveText(
    'E2E Confirmed title'
  );
  expect((await json<TaskDetail>(request, `/tasks/${task.id}`)).title).toBe('E2E Confirmed title');
});

test('M3 review: checklist autosave preserves the cursor after server sanitization', async ({
  page,
  request,
}) => {
  const { task, url } = await fixture(request);
  await page.goto(`${url}?task=${task.id}`);
  const drawer = page.getByRole('dialog', { name: 'Task details' });
  const editor = await editDescription(drawer);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started!: () => void;
  const start = new Promise<void>((resolve) => {
    started = resolve;
  });
  await page.route(`**/api/tasks/${task.id}`, async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    const response = await route.fetch();
    started();
    await gate;
    await route.fulfill({ response });
  });
  await editor.fill('E2E Checklist cursor position');
  await editDescription(drawer);
  await drawer
    .getByRole('toolbar', { name: 'Formatting Task description' })
    .getByRole('button', { name: 'Checklist', exact: true })
    .click();
  await start;
  await editor.evaluate((element) => {
    const text = element.querySelector('li p')?.firstChild;
    if (!text) throw new Error('Missing checklist text');
    (element as HTMLElement).focus();
    window.getSelection()?.setBaseAndExtent(text, 2, text, 2);
  });
  await editor.press('ArrowRight');
  const before = await editor.evaluate(() => window.getSelection()?.anchorOffset);
  expect(before).toBe(3);
  release();
  await expect(drawer.getByText('Description saved', { exact: true })).toBeVisible();
  expect(await editor.evaluate(() => window.getSelection()?.anchorOffset)).toBe(before);
});
