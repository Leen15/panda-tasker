import { test, expect, control, assigneeFilter } from './ui';
import { mkdir } from 'node:fs/promises';
import type { Project, TaskList, Tag, TaskDetail, CustomField } from '../../frontend/src/lib/types';

test('UX2: solid tags, keyboard editing, compact panels, mobile and persisted locale', async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const project = (await (
    await request.post('/api/projects', { data: { name: `E2E UX2 ${Date.now()}` } })
  ).json()) as Project;
  try {
    const list = (await (
      await request.post('/api/lists', {
        data: { projectId: project.id, name: 'E2E Product delivery' },
      })
    ).json()) as TaskList;
    await request.patch(`/api/lists/${list.id}`, {
      data: { description: '<p>E2E Priorities, delivery milestones and project costs.</p>' },
    });
    const tags: Tag[] = [];
    for (const [name, color] of [
      ['Paid', 'teal'],
      ['Review', 'amber'],
      ['Engineering', 'violet'],
    ])
      tags.push(
        (await (
          await request.post(`/api/projects/${project.id}/tags`, {
            data: { name: `E2E ${name}`, color },
          })
        ).json()) as Tag
      );
    const fields: CustomField[] = [];
    for (const name of ['Estimated hours', 'Executed hours', 'Hourly rate'])
      fields.push(
        (await (
          await request.post(`/api/projects/${project.id}/fields`, {
            data: {
              name: `E2E ${name}`,
              type: 'number',
              config: { precision: 2 },
              visibleInListId: list.id,
            },
          })
        ).json()) as CustomField
      );
    const user = (await (await request.get('/api/context')).json()) as { userId: string };
    const tasks: TaskDetail[] = [];
    for (const [index, title] of [
      'Improve customer import',
      'Review monthly report',
      'Update project permissions',
      'Plan next release',
      'Clean duplicate contacts',
      'Verify invoice totals',
      'Update account settings',
      'Check delivery milestones',
    ].entries())
      tasks.push(
        (await (
          await request.post('/api/tasks', {
            data: {
              listId: list.id,
              title: `E2E ${title}`,
              tagIds: index === 0 ? tags.map((tag) => tag.id) : [tags[index % tags.length].id],
              assigneeIds: [user.userId],
              dueDate: '2026-11-12',
              values: Object.fromEntries(
                fields.map((field, i) => [
                  field.id,
                  index === 0 && i === 0 ? '1.5' : String((index + 1) * (i + 1)),
                ])
              ),
            },
          })
        ).json()) as TaskDetail
      );
    await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
    await page.goto(`/projects/${project.id}/lists/${list.id}`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.task-row')).toHaveCount(8);
    await mkdir('/tmp/codex-delegate', { recursive: true });
    const shot = (name: string) =>
      page.screenshot({ path: `/tmp/codex-delegate/pt-ux2-${name}.png` });
    await expect(
      page.getByRole('button', { name: `E2E Estimated hours ${tasks[0].title}`, exact: true })
    ).toHaveText('1.5');
    await shot('desktop-list');
    const trigger = page
      .locator(`[data-task-id="${tasks[0].id}"]`)
      .getByRole('button', { name: `Tags ${tasks[0].title}`, exact: true });
    await trigger.click();
    const selected = page.getByTestId('selected-tags');
    await expect(selected.locator('.tag-pill')).toHaveCount(3);
    await expect(selected.locator('.tag-pill').filter({ hasText: 'Paid' })).toHaveCSS(
      'background-color',
      'rgb(52, 168, 161)'
    );
    await shot('tag-popover');
    await selected.getByRole('button', { name: 'Remove tag E2E Review', exact: true }).click();
    await expect(selected.locator('.tag-pill')).toHaveCount(2);
    const input = page.getByRole('combobox', { name: 'Search or create tags', exact: true });
    await input.fill('E2E Keyboard tag');
    await input.press('Enter');
    await expect(selected).toContainText('E2E Keyboard tag');
    await expect(input).toHaveValue('');
    await expect(input).toBeEditable();
    const lastChip = await selected.locator('.tag-pill').last().innerText();
    await input.press('Backspace');
    await expect(selected.locator('.tag-pill')).toHaveCount(2);
    await expect(selected).not.toContainText(lastChip);
    await input.fill('E2E Rev');
    await input.press('ArrowDown');
    await input.press('Enter');
    await expect(selected.locator('.tag-pill')).toHaveCount(3);
    await input.press('Escape');
    await expect(selected).toHaveCount(0);
    await page.reload();
    const persisted = (await (await request.get(`/api/tasks/${tasks[0].id}`)).json()) as TaskDetail;
    expect(persisted.tagIds).toHaveLength(3);
    await control(page, 'Customize view');
    await expect(page.getByRole('dialog', { name: 'Customize view', exact: true })).toBeVisible();
    await shot('view-panel');
    await page.keyboard.press('Escape');
    await control(page, 'Assignees');
    await expect(page.getByRole('textbox', { name: 'Search assignees' })).toBeVisible();
    await shot('assignee-panel');
    await page.keyboard.press('Escape');
    await assigneeFilter(page, user.userId);
    await expect(page.locator('.task-row')).toHaveCount(8);
    await assigneeFilter(page, '');
    await control(page, 'Search');
    const search = page.getByRole('textbox', { name: `Search in ${list.name}` });
    await search.fill('customer');
    await expect(page.locator('.task-row')).toHaveCount(1);
    expect(page.url()).toContain('customer');
    await search.fill('');
    await expect(page.locator('.task-row')).toHaveCount(8);
    await search.press('Escape');
    await expect(search).toHaveCount(0);
    const group = page.getByRole('button', { name: `Group ${list.statuses[0].name}`, exact: true });
    await group.click();
    await expect(group).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('button', { name: 'Task', exact: true }).click();
    await page.getByRole('menuitem', { name: list.statuses[0].name, exact: true }).click();
    const creator = page.getByRole('dialog', { name: 'New task', exact: true });
    await creator
      .getByRole('textbox', { name: 'Task title', exact: true })
      .fill('E2E Created from toolbar');
    const creation = page.waitForResponse(
      (response) => response.url().endsWith('/api/tasks') && response.request().method() === 'POST'
    );
    await creator.getByRole('button', { name: 'Add', exact: true }).click();
    const created = (await (await creation).json()) as TaskDetail;
    await expect(creator).toHaveCount(0);
    const stored = (await (await request.get(`/api/tasks/${created.id}`)).json()) as TaskDetail;
    expect(stored.title).toBe('E2E Created from toolbar');
    expect(stored.statusId).toBe(list.statuses[0].id);
    expect((await request.post(`/api/tasks/${created.id}/archive`)).ok()).toBeTruthy();
    await page.reload();
    await group.click();
    await expect(page.locator('.task-row')).toHaveCount(8);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('mobile-task-list')).toBeVisible();
    await expect(page.locator('select:visible')).toHaveCount(0);
    await expect(page.getByText('All changes saved', { exact: true })).toHaveCount(0);
    const first = page.locator(`[data-task-id="${tasks[0].id}"]`);
    expect((await first.boundingBox())!.y).toBeLessThan(390);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    ).toBeTruthy();
    await shot('mobile-list');
    const offerInstall = () =>
      page.evaluate(() => {
        const event = new Event('beforeinstallprompt');
        Object.assign(event, {
          prompt: async () => {},
          userChoice: Promise.resolve({ outcome: 'dismissed' }),
        });
        window.dispatchEvent(event);
      });
    await offerInstall();
    const banner = page.getByRole('status').filter({ hasText: 'Install Panda Tasker' });
    await expect(banner).toBeVisible();
    const bannerBox = await banner.boundingBox();
    expect(bannerBox!.y + bannerBox!.height).toBeLessThan((await first.boundingBox())!.y);
    await banner.getByRole('button', { name: 'Later', exact: true }).click();
    await page.reload();
    await expect(first).toBeVisible();
    await offerInstall();
    await expect(banner).toHaveCount(0);

    await control(page, 'Filters');
    await expect(page.getByRole('dialog', { name: 'Filters', exact: true })).toBeVisible();
    await shot('mobile-filters');
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1512, height: 1100 });
    await control(page, 'Language');
    await page.getByRole('menuitemradio', { name: 'Italiano', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'it');
    await expect(
      page.getByRole('button', { name: 'Personalizza vista', exact: true })
    ).toBeVisible();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'it');
    await page.getByRole('button', { name: 'Personalizza vista', exact: true }).click();
    await expect(
      page.getByRole('dialog', { name: 'Personalizza vista', exact: true })
    ).toBeVisible();
    await expect(
      page
        .getByRole('dialog', { name: 'Personalizza vista', exact: true })
        .getByRole('button', { name: 'Chiudi', exact: true })
    ).toBeVisible();
    await page
      .getByRole('dialog', { name: 'Personalizza vista', exact: true })
      .getByRole('button', { name: 'Chiudi', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: `Scadenza ${tasks[0].title}`, exact: true })
    ).toHaveText('12 nov 2026');
    await expect(
      page.getByRole('button', { name: `E2E Estimated hours ${tasks[0].title}`, exact: true })
    ).toHaveText('1,5');
    await expect(page.locator('link[rel=manifest]')).toHaveAttribute(
      'href',
      '/manifest.it.webmanifest'
    );
    await shot('italian');
    expect(errors).toEqual([]);
  } finally {
    expect((await request.post(`/api/projects/${project.id}/archive`)).ok()).toBeTruthy();
    const active = (await (await request.get('/api/projects')).json()) as Project[];
    expect(active.filter((project) => project.name.startsWith('E2E '))).toHaveLength(0);
  }
});
