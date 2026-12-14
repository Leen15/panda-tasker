import { test, expect, control, searchInput, assigneeFilter, expectAssignee } from './ui';
import { request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import type { CustomField, Project, Tag, TaskDetail, TaskList } from '../../frontend/src/lib/types';

async function post<T>(request: APIRequestContext, path: string, data: unknown): Promise<T> {
  const response = await request.post(`/api${path}`, { data });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json() as Promise<T>;
}

test.afterEach(async () => {
  const cleanup = await playwrightRequest.newContext({
    baseURL: `http://127.0.0.1:${process.env.PT_E2E_PORT ?? '4300'}`,
  });
  try {
    const projects = (await (await cleanup.get('/api/projects')).json()) as Project[];
    for (const project of projects.filter((item) => item.name.startsWith('E2E ')))
      expect((await cleanup.post(`/api/projects/${project.id}/archive`)).ok()).toBeTruthy();
    const remaining = (await (await cleanup.get('/api/projects')).json()) as Project[];
    expect(remaining.filter((item) => item.name.startsWith('E2E '))).toHaveLength(0);
    console.log('active_e2e_projects = 0');
  } finally {
    await cleanup.dispose();
  }
});

test('UX1: inline tags, project manager, compact description, aligned cells and centered task workspace', async ({
  page,
  request,
}) => {
  const project = await post<Project>(request, '/projects', { name: `E2E UX1 ${Date.now()}` });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.addInitScript(() => localStorage.setItem('panda-theme', 'dark'));
  const list = await post<TaskList>(request, '/lists', {
    projectId: project.id,
    name: 'E2E Attività e consulenze',
  });
  const fields: CustomField[] = [];
  for (const [name, type] of [
    ['Ore stimate', 'number'],
    ['Ore eseguite', 'number'],
    ['Tariffa oraria', 'currency'],
    ['Note', 'text'],
  ] as const) {
    fields.push(
      await post<CustomField>(request, `/projects/${project.id}/fields`, {
        name,
        type,
        config: type === 'currency' ? { currency: 'EUR', precision: 2 } : {},
        visibleInListId: list.id,
      })
    );
  }
  const tags: Tag[] = [];
  for (const [name, color] of [
    ['pagato', 'teal'],
    ['consulenza', 'blue'],
    ['novembre', 'violet'],
    ['priorità', 'orange'],
  ])
    tags.push(await post<Tag>(request, `/projects/${project.id}/tags`, { name, color }));
  const current = (await (await request.get('/api/context')).json()) as { userId: string };
  const tasks: TaskDetail[] = [];
  for (const [index, title] of [
    'E2E Analisi dei requisiti e revisione del progetto',
    'E2E Aggiornamento report clienti',
    'E2E Verifica finale',
  ].entries()) {
    tasks.push(
      await post<TaskDetail>(request, '/tasks', {
        listId: list.id,
        title,
        tagIds: tags.slice(0, index === 0 ? 4 : 1).map((tag) => tag.id),
        assigneeIds: index === 0 ? [current.userId] : [],
        dueDate: '2026-11-15',
        values: {
          [fields[0].id]: '8',
          [fields[1].id]: '8.1',
          [fields[2].id]: '40',
          [fields[3].id]: 'Note operative',
        },
        description: '<p>Preparare la revisione dei report e verificare i dati dei clienti.</p>',
      })
    );
  }
  for (const task of tasks.slice(1))
    expect(
      (await request.patch(`/api/tasks/${task.id}`, { data: { assigneeIds: [] } })).ok()
    ).toBeTruthy();
  const refreshed = (await (await request.get(`/api/lists/${list.id}`)).json()) as TaskList;
  const startColumn = refreshed.columns.find((column) => column.builtin === 'start_date')!;
  expect(
    (
      await request.patch(`/api/lists/${list.id}/columns/${startColumn.id}`, {
        data: { isVisible: true },
      })
    ).ok()
  ).toBeTruthy();
  const description =
    '<p>Obiettivi del trimestre e note operative.</p>' +
    '<p>Controllare qualità, avanzamento e rendicontazione del progetto.</p>'.repeat(5);
  expect(
    (await request.patch(`/api/lists/${list.id}`, { data: { description } })).ok()
  ).toBeTruthy();
  await post(request, `/tasks/${tasks[0].id}/comments`, {
    body: '<p>Confermati i requisiti. Procediamo con la revisione.</p>',
  });
  expect(
    (
      await request.post(
        `/api/tasks/${tasks[0].id}/attachments?name=E2E-note.txt&mimeType=text%2Fplain`,
        {
          data: Buffer.from('E2E Note operative'),
          headers: { 'Content-Type': 'application/octet-stream' },
        }
      )
    ).ok()
  ).toBeTruthy();
  const url = `/projects/${project.id}/lists/${list.id}`;
  await page.goto(url);
  await control(page, 'Theme');
  await page.getByRole('menuitemradio', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.getByRole('columnheader', { name: /^Tag$/ })).toHaveCount(0);
  const row = page.locator(`[data-task-id="${tasks[0].id}"]`);
  const tagArea = row.getByRole('button', { name: `Tags ${tasks[0].title}`, exact: true });
  await expect(tagArea).toContainText('+');
  await expect(page.getByRole('textbox', { name: 'List description' })).toHaveCount(0);
  await expect(page.getByRole('toolbar', { name: 'Formatting List description' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show all', exact: true }).click();
  await page.getByRole('button', { name: 'Show less', exact: true }).click();
  await page.getByRole('button', { name: 'Edit list description' }).click();
  const editor = page.getByRole('textbox', { name: 'List description', exact: true });
  await editor.fill('Descrizione compatta aggiornata');
  await (await searchInput(page, `Search in ${list.name}`)).focus();
  await expect(editor).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit list description' }).click();
  await editor.fill('Descrizione compatta salvata con Escape');
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit list description' })).toContainText(
    'Descrizione compatta salvata con Escape'
  );
  await expect
    .poll(() =>
      page
        .getByRole('table')
        .evaluate((table) => table.scrollWidth <= table.parentElement!.parentElement!.clientWidth)
    )
    .toBeTruthy();
  await mkdir('/tmp/codex-delegate', { recursive: true });
  for (const width of [1280, 1366, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect
      .poll(() =>
        page
          .getByRole('table')
          .evaluate((table) => table.scrollWidth <= table.parentElement!.parentElement!.clientWidth)
      )
      .toBeTruthy();
  }
  await page.screenshot({ path: '/tmp/codex-delegate/pt-ux1-list.png' });
  const currency = row.getByRole('button', {
    name: `Tariffa oraria ${tasks[0].title}`,
    exact: true,
  });
  const before = await currency.boundingBox();
  const currencyFont = await currency.evaluate((element) => getComputedStyle(element).fontSize);
  await currency.hover();
  expect(await currency.boundingBox()).toEqual(before);
  await expect(currency).toHaveText('€40.00');
  await expect(row.locator('input[data-inline-edit]')).toHaveCount(0);
  await page.screenshot({ path: '/tmp/codex-delegate/pt-ux1-cell-hover.png' });
  await currency.click();
  const input = row.getByRole('textbox', { name: `Tariffa oraria ${tasks[0].title}` });
  expect(await input.boundingBox()).toEqual(before);
  await expect(input).toHaveCSS('text-align', 'right');
  await expect(input).toHaveCSS('font-size', currencyFont);
  await expect(input).toHaveValue('40');
  await input.fill('42.5');
  await input.press('Enter');
  await expect(currency).toHaveText('€42.50');
  for (const label of [`Ore stimate ${tasks[0].title}`, `Note ${tasks[0].title}`]) {
    const display = row.getByRole('button', { name: label, exact: true });
    const bounds = await display.boundingBox();
    const font = await display.evaluate((element) => getComputedStyle(element).fontSize);
    await display.hover();
    expect(await display.boundingBox()).toEqual(bounds);
    await display.click();
    const editing = row.getByRole('textbox', { name: label, exact: true });
    expect(await editing.boundingBox()).toEqual(bounds);
    await expect(editing).toHaveCSS('font-size', font);
    await editing.press('Escape');
  }
  for (const control of [
    row.getByRole('button', { name: `Due ${tasks[0].title}`, exact: true }),
    row.getByRole('button', { name: `Status ${tasks[0].title}`, exact: true }),
  ]) {
    const bounds = await control.boundingBox();
    await control.hover();
    expect(await control.boundingBox()).toEqual(bounds);
  }
  await page.goto(
    `${url}?views=${encodeURIComponent(JSON.stringify({ [list.id]: { assignedToMe: true } }))}`
  );
  await expectAssignee(page, current.userId);
  await expect
    .poll(() => new URL(page.url()).searchParams.get('views'))
    .not.toContain('assignedToMe');
  await assigneeFilter(page, current.userId);
  await expect(page.locator('.task-row')).toHaveCount(1);
  expect(new URL(page.url()).searchParams.get('views')).not.toContain('assignedToMe');
  await page.reload();
  await expectAssignee(page, current.userId);
  await assigneeFilter(page, '');
  await tagArea.click();
  await page.getByRole('button', { name: 'Manage tags', exact: true }).click();
  const manager = page.getByRole('dialog', { name: 'Manage tags', exact: true });
  await expect(manager).toBeVisible();
  const managed = manager.getByRole('region', { name: 'Manage pagato', exact: true });
  await expect(managed).toContainText('3 tasks');
  await managed.getByRole('button', { name: 'Rename tag pagato' }).click();
  await managed.getByRole('textbox', { name: 'Rename tag pagato' }).fill('fatturato');
  await managed.getByRole('textbox', { name: 'Rename tag pagato' }).press('Enter');
  await manager.getByRole('button', { name: 'violet for fatturato' }).click();
  await expect(manager.getByRole('button', { name: 'violet for fatturato' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await page.screenshot({ path: '/tmp/codex-delegate/pt-ux1-tags-manager.png' });
  await manager.getByRole('button', { name: 'Delete tag fatturato' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(manager.getByRole('button', { name: 'Rename tag fatturato' })).toBeVisible();
  await manager.getByRole('button', { name: 'Delete tag fatturato' }).click();
  await page.getByRole('button', { name: 'Confirm tag deletion' }).click();
  await expect(manager.getByRole('button', { name: 'Rename tag fatturato' })).toHaveCount(0);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await manager.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(manager).toHaveCount(0);
  expect(
    ((await (await request.get(`/api/tasks/${tasks[0].id}`)).json()) as TaskDetail).tagIds
  ).not.toContain(tags[0].id);
  await page.getByRole('button', { name: `Project options ${project.name}` }).click();
  await page.getByRole('menuitem', { name: 'Manage tags', exact: true }).click();
  await expect(manager).toBeVisible();
  await page.keyboard.press('Escape');
  await tagArea.click();
  await page.getByRole('option', { name: 'Manage tags', exact: true }).click();
  await expect(manager).toBeVisible();
  await page.keyboard.press('Escape');
  await row.getByRole('button', { name: tasks[0].title, exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Task details', exact: true });
  await expect(modal).toBeVisible();
  const box = await modal.boundingBox();
  expect(box!.width).toBeGreaterThan(1200);
  expect(Math.abs(box!.x - (1440 - box!.width) / 2)).toBeLessThan(2);
  await expect(modal.getByRole('region', { name: 'Fields', exact: true })).toContainText(
    'Tariffa oraria'
  );
  const composer = modal.locator('.comment-composer');
  const pinned = await composer.boundingBox();
  await modal.locator('.timeline-entries').evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  expect(await composer.boundingBox()).toEqual(pinned);
  await page.screenshot({ path: '/tmp/codex-delegate/pt-ux1-task-modal.png' });
  await modal.getByRole('button', { name: 'Next task' }).click();
  await expect(modal.getByRole('button', { name: 'Task title', exact: true })).toHaveText(
    tasks[1].title
  );
  await modal.getByRole('button', { name: 'Previous task' }).click();
  await expect(modal.getByRole('button', { name: 'Task title', exact: true })).toHaveText(
    tasks[0].title
  );
  await modal.getByRole('button', { name: 'Open full page' }).click();
  await expect(page).toHaveURL(`/tasks/${tasks[0].code}`);
  await expect(page.locator('.task-workspace-panels > aside')).toBeVisible();
  await page.getByRole('button', { name: 'Open in modal' }).click();
  await modal.getByRole('button', { name: 'Close', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('mobile-task-list')).toBeVisible();
  const mobile = page.locator(`[data-task-id="${tasks[0].id}"]`);
  await expect(mobile.locator('.inline-tags')).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  ).toBeTruthy();
  await page.screenshot({ path: '/tmp/codex-delegate/pt-ux1-mobile-list.png', fullPage: true });
  await page.goto(`${url}?task=${tasks[0].id}`);
  const mobileBox = await modal.boundingBox();
  expect(mobileBox!.width).toBe(390);
  expect(mobileBox!.height).toBe(844);
  await expect(modal.getByRole('textbox', { name: 'Write a comment' })).toBeAttached();
  expect(errors).toEqual([]);
});
