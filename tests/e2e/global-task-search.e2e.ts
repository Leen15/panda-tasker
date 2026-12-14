import type { APIRequestContext } from '@playwright/test';
import { editDescription, expect, searchInput, test } from './ui';

async function create(request: APIRequestContext, path: string, data: object) {
  const response = await request.post(`/api${path}`, { data });
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()) as { id: string; code: string };
}

test('renames a code and opens its aliases from both searches and shared links', async ({
  context,
  page,
  request,
}) => {
  const project = await create(request, '/projects', { name: 'Code lookup project' });
  const destination = await create(request, '/projects', { name: 'Code lookup destination' });
  try {
    const list = await create(request, '/lists', {
      projectId: project.id,
      name: 'Code lookup list',
    });
    const target = await create(request, '/lists', {
      projectId: destination.id,
      name: 'Destination list',
    });
    const task = await create(request, '/tasks', { listId: list.id, title: 'Find me by code' });
    await create(request, '/tasks', { listId: list.id, title: 'Separate task' });

    await page.goto(`/projects/${project.code}`);
    await page
      .locator('main')
      .getByRole('button', { name: 'Project options Code lookup project' })
      .click();
    await page.getByRole('menuitem', { name: 'Change project code' }).click();
    const dialog = page.getByRole('dialog', { name: 'Change project code' });
    const newCode = `C${Date.now().toString(36).slice(-5).toUpperCase()}`;
    await dialog.getByLabel('Project code', { exact: true }).fill(newCode.toLowerCase());
    await dialog.getByRole('button', { name: 'Change project code' }).click();
    await expect(page).toHaveURL(`/projects/${newCode}`);
    await page.goto(`/projects/${project.code}/lists/${list.id}`);
    await expect(page).toHaveURL(`/projects/${newCode}/lists/${list.id}`);
    await (await searchInput(page, 'Search in Code lookup list')).fill(task.code.toLowerCase());
    await expect(page.locator('.task-row')).toHaveCount(1);
    await expect(page.locator('.task-row')).toContainText('Find me by code');

    const response = await request.post(`/api/tasks/${task.id}/move`, {
      data: { listId: target.id },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    const moved = (await response.json()) as { code: string };
    await page.getByRole('button', { name: 'Search tasks', exact: true }).click();
    await page.getByRole('combobox', { name: 'Search tasks' }).fill(task.code.toLowerCase());
    const match = page.getByRole('option', { name: /Find me by code/ });
    await expect(match).toContainText('Code match');
    await match.click();
    await expect(page).toHaveURL(`/tasks/${moved.code}`);
    await page.goto(`/tasks/${task.code}`);
    await expect(page).toHaveURL(`/tasks/${moved.code}`);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'Copy link', exact: true }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
  } finally {
    await request.post(`/api/projects/${project.id}/archive`);
    await request.post(`/api/projects/${destination.id}/archive`);
  }
});

test('global search previews results and returns to the same selection and scroll position', async ({
  page,
  request,
}) => {
  const term = `release-${Date.now()}`;
  const project = await create(request, '/projects', { name: 'Search source' });
  const other = await create(request, '/projects', { name: 'Search destination' });
  try {
    const local = await create(request, '/lists', { projectId: project.id, name: 'Planning' });
    const remote = await create(request, '/lists', { projectId: other.id, name: 'Launch' });
    const commentTask = await create(request, '/tasks', {
      listId: remote.id,
      title: 'Review QA notes',
    });
    await create(request, `/tasks/${commentTask.id}/comments`, {
      body: `<p>QA confirmed <strong>${term}</strong> on Tuesday.</p>`,
    });
    const description = await create(request, '/tasks', {
      listId: remote.id,
      title: 'Update checklist',
      description: `<p>Checklist for ${term}</p>`,
    });
    for (let index = 0; index < 8; index++)
      await create(request, '/tasks', { listId: local.id, title: `Prepare ${term} ${index}` });

    await page.goto(`/projects/${project.id}/lists/${local.id}`);
    await page.getByRole('button', { name: 'Search tasks', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Search tasks' });
    const field = dialog.getByRole('combobox', { name: 'Search tasks' });
    await expect(field).toBeFocused();
    await field.fill(term);
    await expect(dialog.getByRole('option')).toHaveCount(10);
    await expect(dialog.getByRole('complementary', { name: 'Task preview' })).toContainText(
      'Planning'
    );
    await field.press('ArrowDown');
    await expect(dialog.getByRole('option', { selected: true })).toContainText(`Prepare ${term} 6`);

    const comment = dialog.getByRole('option', { name: /Review QA notes/ });
    await comment.scrollIntoViewIfNeeded();
    await comment.hover();
    const preview = dialog.getByRole('complementary', { name: 'Task preview' });
    await expect(preview).toContainText('QA confirmed');
    await expect(preview.locator('mark')).toHaveText(term);
    const scroll = comment.locator('xpath=../..');
    const position = await scroll.evaluate((element) => element.scrollTop);
    expect(position).toBeGreaterThan(0);
    await comment.click();
    await expect(page).toHaveURL(`/tasks/${commentTask.code}`);
    await expect(page.getByRole('button', { name: 'Task title', exact: true })).toHaveText(
      'Review QA notes'
    );
    await page.getByRole('button', { name: 'Search tasks', exact: true }).click();
    await field.fill(`Checklist for ${term}`);
    await expect(dialog.getByRole('option')).toHaveCount(1);
    await expect(dialog.getByRole('option')).toContainText('Update checklist');
    await field.press('Escape');
    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: 'Back to results', exact: true }).click();
    await expect(field).toHaveValue(term);
    await expect(comment).toBeFocused();
    await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBe(position);
    await expect(dialog.getByRole('option')).toHaveCount(10);

    await comment.press('ArrowUp');
    await expect(dialog.getByRole('option', { selected: true })).toContainText('Update checklist');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`/tasks/${description.code}`);
    await page.keyboard.press('ControlOrMeta+k');
    await field.fill(`QA confirmed ${term}`);
    await expect(dialog.getByRole('option')).toHaveCount(1);
    await expect(dialog.getByRole('option')).toContainText('Review QA notes');
    await field.press('Escape');
    await page.goBack();
    await expect(field).toHaveValue(term);
    await expect(dialog.getByRole('option', { name: /Update checklist/ })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.keyboard.press('ControlOrMeta+k');
    await expect(field).toHaveValue(term);
    await expect(preview).toBeHidden();
    await expect(comment).toContainText('QA confirmed');
    await comment.click();
    await expect(page).toHaveURL(`/tasks/${commentTask.code}`);
    await page.getByRole('button', { name: 'Back to results', exact: true }).click();
    await expect(comment).toBeFocused();
  } finally {
    await request.post(`/api/projects/${project.id}/archive`);
    await request.post(`/api/projects/${other.id}/archive`);
  }
});

test('search leaves navigation keys available to the IME while composing text', async ({
  page,
  request,
}) => {
  const term = `composition-${Date.now()}`;
  const project = await create(request, '/projects', { name: 'Search composition' });
  try {
    const list = await create(request, '/lists', { projectId: project.id, name: 'Planning' });
    for (const prefix of ['First', 'Second'])
      await create(request, '/tasks', { listId: list.id, title: `${prefix} ${term}` });

    await page.goto(`/projects/${project.id}/lists/${list.id}`);
    await page.getByRole('button', { name: 'Search tasks', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Search tasks' });
    const field = dialog.getByRole('combobox', { name: 'Search tasks' });
    await expect(field).toBeFocused();
    await field.fill(term);
    const results = dialog.getByRole('option');
    await expect(results).toHaveCount(2);
    const selected = dialog.getByRole('option', { selected: true });
    const selectedId = await selected.getAttribute('id');
    const handledKeys = await field.evaluate((element) =>
      ['ArrowDown', 'ArrowUp', 'Enter'].filter(
        (key) =>
          !element.dispatchEvent(
            new KeyboardEvent('keydown', {
              key,
              bubbles: true,
              cancelable: true,
              isComposing: true,
            })
          )
      )
    );
    expect(handledKeys).toEqual([]);
    await expect(selected).toHaveAttribute('id', selectedId!);
    await field.press('ArrowDown');
    await expect(selected).not.toHaveAttribute('id', selectedId!);
    await expect(field).toBeFocused();
  } finally {
    await request.post(`/api/projects/${project.id}/archive`);
  }
});

for (const source of ['description', 'comment'] as const) {
  test(`search refreshes after a pending ${source} save completes`, async ({ page, request }) => {
    const term = `pending-${source}-${Date.now()}`;
    const project = await create(request, '/projects', { name: 'Search refresh' });
    const save = Promise.withResolvers<void>();
    try {
      const list = await create(request, '/lists', { projectId: project.id, name: 'Planning' });
      const task = await create(request, '/tasks', {
        listId: list.id,
        title: 'Review QA notes',
        ...(source === 'description' && { description: `<p>QA confirmed ${term}.</p>` }),
      });
      const comment =
        source === 'comment'
          ? await create(request, `/tasks/${task.id}/comments`, {
              body: `<p>QA confirmed ${term}.</p>`,
            })
          : undefined;
      const started = Promise.withResolvers<void>();
      const savePath = comment ? `/api/comments/${comment.id}` : `/api/tasks/${task.id}`;
      await page.route(`**${savePath}`, async (route) => {
        if (route.request().method() === 'PATCH') {
          started.resolve();
          await save.promise;
        }
        await route.continue();
      });

      await page.goto(`/projects/${project.id}/lists/${list.id}`);
      await page.getByRole('button', { name: 'Search tasks', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Search tasks' });
      const field = dialog.getByRole('combobox', { name: 'Search tasks' });
      await expect(field).toBeFocused();
      await field.fill(term);
      const result = dialog.getByRole('option', { name: /Review QA notes/ });
      await expect(result).toBeVisible();
      await result.click();
      if (comment) {
        await page.getByRole('button', { name: 'Edit comment', exact: true }).click();
        await page.getByRole('textbox', { name: 'Edit comment', exact: true }).fill('QA updated.');
        await page.getByRole('button', { name: 'Save comment', exact: true }).click();
      } else {
        const editor = await editDescription(page);
        await expect(editor).toBeFocused();
        await editor.press('ControlOrMeta+a');
        await page.keyboard.insertText('QA updated.');
        await expect(editor).toHaveText('QA updated.');
      }

      const reopenedSearch = page.waitForResponse(
        (response) => new URL(response.url()).pathname === '/api/tasks/search'
      );
      await page.getByRole('button', { name: 'Back to results', exact: true }).click();
      await started.promise;
      await (await reopenedSearch).finished();
      await expect(result).toBeVisible();
      const saved = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' && new URL(response.url()).pathname === savePath
      );
      save.resolve();
      expect((await saved).ok()).toBeTruthy();
      await expect(dialog.getByText('No matching tasks.')).toBeVisible();
    } finally {
      save.resolve();
      await request.post(`/api/projects/${project.id}/archive`);
    }
  });
}

for (const kind of ['project', 'list'] as const) {
  test(`search refreshes the ${kind} name when a pending rename completes`, async ({
    page,
    request,
  }) => {
    const term = `rename-${kind}-${Date.now()}`;
    const projectName = 'Search project before rename';
    const listName = 'Search list before rename';
    const project = await create(request, '/projects', { name: projectName });
    const rename = Promise.withResolvers<void>();
    try {
      const list = await create(request, '/lists', { projectId: project.id, name: listName });
      await create(request, '/tasks', { listId: list.id, title: `Prepare ${term}` });
      const started = Promise.withResolvers<void>();
      const renamePath =
        kind === 'project' ? `/api/projects/${project.id}` : `/api/lists/${list.id}`;
      await page.route(`**${renamePath}`, async (route) => {
        if (route.request().method() === 'PATCH') {
          started.resolve();
          await rename.promise;
        }
        await route.continue();
      });

      const projectUrl = `/projects/${project.id}`;
      await page.goto(kind === 'project' ? projectUrl : `${projectUrl}/lists/${list.id}`);
      if (kind === 'project') {
        await page
          .getByRole('main')
          .getByRole('button', { name: `Project options ${projectName}` })
          .click();
        await page.getByRole('menuitem', { name: 'Rename project', exact: true }).click();
      } else {
        await page.getByRole('button', { name: 'List actions', exact: true }).click();
        await page.getByRole('button', { name: 'Rename list', exact: true }).click();
      }
      const name = page.getByRole('textbox', {
        name: kind === 'project' ? 'Project name' : 'List name',
        exact: true,
      });
      const newName = `Updated search ${kind}`;
      await name.fill(newName);
      await name.press('Enter');
      await started.promise;

      await page.getByRole('button', { name: 'Search tasks', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Search tasks' });
      const field = dialog.getByRole('combobox', { name: 'Search tasks' });
      await expect(field).toBeFocused();
      await field.fill(term);
      const result = dialog.getByRole('option');
      const preview = dialog.getByRole('complementary', { name: 'Task preview' });
      const oldName = kind === 'project' ? projectName : listName;
      await expect(result).toContainText(oldName);
      await expect(preview).toContainText(oldName);
      const saved = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' && new URL(response.url()).pathname === renamePath
      );
      rename.resolve();
      expect((await saved).ok()).toBeTruthy();
      await expect(result).toContainText(newName);
      await expect(preview).toContainText(newName);
      await expect(field).toHaveValue(term);
    } finally {
      rename.resolve();
      await request.post(`/api/projects/${project.id}/archive`);
    }
  });
}

test('pagination stays visible after scrolling the search results in a short desktop viewport', async ({
  page,
  request,
}) => {
  const term = `pagination-${Date.now()}`;
  const project = await create(request, '/projects', { name: 'Search pagination' });
  try {
    const list = await create(request, '/lists', { projectId: project.id, name: 'Planning' });
    for (let index = 0; index < 31; index++)
      await create(request, '/tasks', { listId: list.id, title: `Prepare ${term} ${index}` });

    await page.setViewportSize({ width: 1024, height: 400 });
    await page.goto(`/projects/${project.id}/lists/${list.id}`);
    await page.getByRole('button', { name: 'Search tasks', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Search tasks' });
    const field = dialog.getByRole('combobox', { name: 'Search tasks' });
    await expect(field).toBeFocused();
    await field.fill(term);
    const loadMore = dialog.getByRole('button', { name: 'Load more results', exact: true });
    await loadMore.evaluate((element) => {
      const scroller = element.parentElement!;
      scroller.scrollTop = scroller.scrollHeight;
    });
    await expect(loadMore).toBeInViewport({ ratio: 1 });
    await loadMore.click();
    await expect(dialog.getByRole('option')).toHaveCount(31);
  } finally {
    await request.post(`/api/projects/${project.id}/archive`);
  }
});
