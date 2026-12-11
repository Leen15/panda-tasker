import { expect, test, type APIRequestContext } from '@playwright/test';

async function create(request: APIRequestContext, path: string, data: object) {
  const response = await request.post(`/api${path}`, { data });
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()) as { id: string };
}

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
    await expect(page).toHaveURL(`/tasks/${commentTask.id}`);
    await expect(page.getByRole('button', { name: 'Task title', exact: true })).toHaveText(
      'Review QA notes'
    );
    await page.getByRole('button', { name: 'Back to results', exact: true }).click();
    await expect(field).toHaveValue(term);
    await expect(comment).toBeFocused();
    await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBe(position);
    await expect(dialog.getByRole('option')).toHaveCount(10);

    await comment.press('ArrowUp');
    await expect(dialog.getByRole('option', { selected: true })).toContainText('Update checklist');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`/tasks/${description.id}`);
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
    await expect(page).toHaveURL(`/tasks/${commentTask.id}`);
    await page.getByRole('button', { name: 'Back to results', exact: true }).click();
    await expect(comment).toBeFocused();
  } finally {
    await request.post(`/api/projects/${project.id}/archive`);
    await request.post(`/api/projects/${other.id}/archive`);
  }
});
