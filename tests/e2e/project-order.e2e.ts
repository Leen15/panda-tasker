import { test, expect } from './ui';
import type { Project, TaskList } from '../../frontend/src/lib/types';

test('reorders projects from Home and persists the sidebar order', async ({ page, request }) => {
  const projects: Project[] = [];
  try {
    for (const name of ['First', 'Second', 'Third'])
      projects.push(
        (await (
          await request.post('/api/projects', {
            data: { name: `E2E Home order ${name} ${Date.now()}` },
          })
        ).json()) as Project
      );
    await page.goto('/');
    await expect(page.getByRole('dialog', { name: 'Reorder projects', exact: true })).toHaveCount(
      0
    );
    await expect(
      page.locator('main').getByRole('button', { name: /^Reorder project / })
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Reorder projects', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Reorder projects', exact: true });
    await expect(dialog).toBeVisible();
    const handle = page.getByRole('button', {
      name: `Reorder project ${projects[2].name}`,
      exact: true,
    });
    await handle.focus();
    await page.keyboard.press('Space', { delay: 100 });
    await expect(handle).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('ArrowUp', { delay: 100 });
    await expect(page.getByRole('status')).toContainText(projects[1].id);
    await page.keyboard.press('ArrowUp', { delay: 100 });
    await expect(page.getByRole('status')).toContainText(projects[0].id);
    await page.keyboard.press('Space', { delay: 100 });
    const expected = [projects[2].id, projects[0].id, projects[1].id];
    await expect
      .poll(async () =>
        ((await (await request.get('/api/projects')).json()) as Project[])
          .filter((project) => projects.some((p) => p.id === project.id))
          .map((project) => project.id)
      )
      .toEqual(expected);
    await page.reload();
    await expect(page.locator('main [data-project-id]')).toHaveCount(
      (await (await request.get('/api/projects')).json()).length
    );
    const home = await page
      .locator('main [data-project-id]')
      .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-project-id')));
    expect(home.filter((id) => projects.some((p) => p.id === id))).toEqual(expected);
    const sidebar = page.locator('[data-slot="sidebar-content"]');
    const links = await sidebar
      .getByRole('link')
      .evaluateAll((rows) => rows.map((row) => row.getAttribute('href')));
    expect(links.filter((href) => projects.some((p) => href === `/projects/${p.code}`))).toEqual(
      expected.map((id) => `/projects/${projects.find((project) => project.id === id)!.code}`)
    );
    await page.getByRole('button', { name: 'Reorder projects', exact: true }).click();
    const start = (await page
      .getByRole('button', { name: `Reorder project ${projects[2].name}`, exact: true })
      .boundingBox())!;
    const target = (await page
      .getByRole('dialog', { name: 'Reorder projects', exact: true })
      .locator(`[data-project-id="${projects[1].id}"]`)
      .boundingBox())!;
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2 + 12);
    await expect(handle).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.move(start.x + start.width / 2, target.y + target.height / 2, { steps: 15 });
    await page.mouse.up();
    await expect
      .poll(async () =>
        ((await (await request.get('/api/projects')).json()) as Project[])
          .filter((project) => projects.some((p) => p.id === project.id))
          .map((project) => project.id)
      )
      .toEqual(projects.map((project) => project.id));
  } finally {
    for (const project of projects) await request.post(`/api/projects/${project.id}/archive`);
  }
});

test('reorders project lists and persists the sidebar order', async ({ page, request }) => {
  const project = (await (
    await request.post('/api/projects', { data: { name: `E2E List order ${Date.now()}` } })
  ).json()) as Project;
  const lists: TaskList[] = [];
  try {
    for (const name of ['First', 'Second', 'Third'])
      lists.push(
        (await (
          await request.post('/api/lists', {
            data: { projectId: project.id, name: `E2E ${name}` },
          })
        ).json()) as TaskList
      );
    await page.goto(`/projects/${project.code}`);
    await page
      .locator('main')
      .getByRole('button', { name: `Project options ${project.name}` })
      .click();
    await page.getByRole('menuitem', { name: 'Reorder lists', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Reorder lists', exact: true });
    await expect(dialog).toBeVisible();
    const handle = dialog.getByRole('button', {
      name: `Reorder list ${lists[2].name}`,
      exact: true,
    });
    const start = (await handle.boundingBox())!;
    const target = (await dialog.locator(`[data-list-id="${lists[0].id}"]`).boundingBox())!;
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2 + 12);
    await expect(handle).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.move(start.x + start.width / 2, target.y + target.height / 2, { steps: 15 });
    await page.mouse.up();
    const expected = [lists[2].id, lists[0].id, lists[1].id];
    await expect
      .poll(async () =>
        ((await (await request.get(`/api/projects/${project.id}/lists`)).json()) as TaskList[]).map(
          (list) => list.id
        )
      )
      .toEqual(expected);
    await page.reload();
    const sidebar = page.locator('[data-slot="sidebar-content"]');
    await expect
      .poll(async () =>
        (
          await sidebar
            .getByRole('link')
            .evaluateAll((rows) => rows.map((row) => row.getAttribute('href')))
        ).filter((href) => lists.some((list) => href?.endsWith(`/lists/${list.id}`)))
      )
      .toEqual(expected.map((id) => `/projects/${project.code}/lists/${id}`));
  } finally {
    await request.post(`/api/projects/${project.id}/archive`);
  }
});
