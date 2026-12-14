import { test, expect, chooseOption, control } from './ui';
import type { Project, TaskList, TaskDetail } from '../../frontend/src/lib/types';

test('moves tasks and lists from their menus to another project', async ({ page, request }) => {
  const projects: Project[] = [];
  try {
    for (const name of ['Source', 'Target'])
      projects.push(
        (await (
          await request.post('/api/projects', {
            data: { name: `E2E Move ${name} ${Date.now()}` },
          })
        ).json()) as Project
      );
    const createList = async (projectId: string, name: string) =>
      (await (await request.post('/api/lists', { data: { projectId, name } })).json()) as TaskList;
    const source = await createList(projects[0].id, 'E2E Move source');
    const target = await createList(projects[1].id, 'E2E Move target');
    const task = (await (
      await request.post('/api/tasks', { data: { listId: source.id, title: 'E2E Move task' } })
    ).json()) as TaskDetail;
    await page.goto(`/tasks/${task.id}`);
    await page.getByRole('button', { name: `Actions ${task.title}`, exact: true }).click();
    await page.getByRole('menuitem', { name: 'Move to another list', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: `Move “${task.title}”` });
    await expect(dialog).toBeVisible();
    await chooseOption(
      dialog.getByRole('combobox', { name: 'Project', exact: true }),
      projects[1].id
    );
    await chooseOption(dialog.getByRole('combobox', { name: 'List', exact: true }), target.id);
    await expect(dialog.getByRole('button', { name: 'Move', exact: true })).toBeDisabled();
    await chooseOption(
      dialog.getByRole('combobox', { name: 'Destination status', exact: true }),
      target.statuses[1].id
    );
    await dialog.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/${projects[1].code}/lists/${target.id}`));
    expect(await (await request.get(`/api/tasks/${task.id}`)).json()).toMatchObject({
      listId: target.id,
      statusId: target.statuses[1].id,
    });
    await page.goBack();
    await expect(page.getByText('moved the task', { exact: false })).toBeVisible();
    await page.goForward();
    await page.getByRole('checkbox', { name: `Select ${task.title}`, exact: true }).click();
    await page.getByRole('toolbar').getByRole('button', { name: 'Move', exact: true }).click();
    const bulkDialog = page.getByRole('dialog', { name: 'Move', exact: true });
    await chooseOption(
      bulkDialog.getByRole('combobox', { name: 'Project', exact: true }),
      projects[0].id
    );
    await chooseOption(
      bulkDialog.getByRole('combobox', { name: 'Destination list', exact: true }),
      source.id
    );
    await chooseOption(
      bulkDialog.getByRole('combobox', { name: 'Destination status', exact: true }),
      source.statuses[0].id
    );
    await bulkDialog.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(bulkDialog).not.toBeVisible();
    expect(await (await request.get(`/api/tasks/${task.id}`)).json()).toMatchObject({
      listId: source.id,
      statusId: source.statuses[0].id,
    });
    await page.goto(`/projects/${projects[0].code}/lists/${source.id}`);
    await control(page, 'List actions');
    await page.getByRole('button', { name: 'Move to another project', exact: true }).click();
    const moveList = page.getByRole('dialog', { name: `Move “${source.name}”` });
    await chooseOption(
      moveList.getByRole('combobox', { name: 'Project', exact: true }),
      projects[1].id
    );
    await moveList.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/${projects[1].code}/lists/${source.id}`));
    expect((await (await request.get(`/api/lists/${source.id}`)).json()).projectId).toBe(
      projects[1].id
    );
  } finally {
    for (const project of projects) await request.post(`/api/projects/${project.id}/archive`);
  }
});
