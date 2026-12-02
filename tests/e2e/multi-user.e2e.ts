import { test, expect, assigneeFilter, expectAssignee } from './ui';
import { request as playwrightRequest } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { authHeaders, MEMBER_EMAIL } from './auth-fixture';
import type { Project, TaskList, TaskDetail, User } from '../../frontend/src/lib/types';

test('M6 desktop: signed users, admin membership UI, inline assignees and persisted personal filter', async ({
  page,
  request,
}) => {
  const member = await playwrightRequest.newContext({
    baseURL: `http://127.0.0.1:${process.env.PT_E2E_PORT ?? '4300'}`,
    extraHTTPHeaders: await authHeaders(MEMBER_EMAIL),
  });
  let projectId: string | undefined;
  try {
    const context = await member.get('/api/context');
    expect(context.ok()).toBeTruthy();
    const memberId = ((await context.json()) as { userId: string }).userId;
    await request.put(`/api/users/${memberId}/memberships`, { data: { projectIds: [] } });
    expect(await (await member.get('/api/projects')).json()).toEqual([]);
    const project = (await (
      await request.post('/api/projects', { data: { name: `E2E M6 Desktop ${Date.now()}` } })
    ).json()) as Project;
    projectId = project.id;
    const list = (await (
      await request.post('/api/lists', { data: { projectId, name: 'E2E Desktop list' } })
    ).json()) as TaskList;
    const task = (await (
      await request.post('/api/tasks', { data: { listId: list.id, title: 'E2E Assigned work' } })
    ).json()) as TaskDetail;
    expect(task.assigneeIds).toHaveLength(1);
    await request.patch(`/api/tasks/${task.id}`, { data: { assigneeIds: [] } });
    const unassigned = (await (
      await request.post('/api/tasks', { data: { listId: list.id, title: 'E2E Unassigned work' } })
    ).json()) as TaskDetail;
    await request.patch(`/api/tasks/${unassigned.id}`, { data: { assigneeIds: [] } });
    expect((await member.get(`/api/tasks/${task.id}`)).status()).toBe(404);
    const attachmentResponse = await request.post(
      `/api/tasks/${task.id}/attachments?name=E2E-preview.png&mimeType=image%2Fpng`,
      {
        data: Buffer.from('E2E protected image'),
        headers: { 'Content-Type': 'application/octet-stream' },
      }
    );
    expect(attachmentResponse.ok()).toBeTruthy();
    const attachment = (await attachmentResponse.json()) as { id: string };
    expect(
      (await member.get(`/api/attachments/${attachment.id}/download?inline=true`)).status()
    ).toBe(404);

    await page.goto('/admin/users');
    await expect(page.getByRole('heading', { name: 'Administration' })).toBeVisible();
    await page.getByRole('button', { name: 'User menu', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Sign out' })).toHaveAttribute(
      'href',
      '/logout'
    );
    await page.keyboard.press('Escape');
    const row = page.getByRole('row').filter({ hasText: MEMBER_EMAIL });
    await row.getByRole('button', { name: 'Manage projects' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText(project.name, { exact: true }).click();
    await dialog.getByRole('button', { name: 'Save memberships' }).click();
    await expect(dialog.getByRole('status')).toHaveText('Memberships saved');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await member.get(`/api/tasks/${task.id}`)).status()).toBe(200);
    const previewResponse = await member.get(
      `/api/attachments/${attachment.id}/download?inline=true`
    );
    expect(previewResponse.status()).toBe(200);
    expect(previewResponse.headers()['content-type']).toBe('image/png');
    expect(previewResponse.headers()['content-disposition']).toContain('inline;');

    await mkdir('/tmp/codex-delegate', { recursive: true });
    await page.screenshot({ path: '/tmp/codex-delegate/pt-m6-admin-users.png', fullPage: true });
    await page.goto(`/projects/${project.id}/lists/${list.id}`);
    await page.getByRole('button', { name: `Assignees ${task.title}`, exact: true }).click();
    await page
      .getByRole('listbox')
      .getByRole('option', { name: /E2E Admin/ })
      .click();
    await expect
      .poll(
        async () =>
          ((await (await request.get(`/api/tasks/${task.id}`)).json()) as TaskDetail).assigneeIds
            .length
      )
      .toBe(1);
    await page.keyboard.press('Escape');
    const currentUser = (await (await request.get('/api/context')).json()) as { userId: string };
    await assigneeFilter(page, currentUser.userId);
    await expect(
      page.getByRole('button', { name: 'E2E Unassigned work', exact: true })
    ).toHaveCount(0);
    await expect(page.getByRole('button', { name: task.title, exact: true })).toBeVisible();
    expect(page.url()).toContain('assigneeIds');
    expect(page.url()).not.toContain('assignedToMe');
    await page.reload();
    await expectAssignee(page, currentUser.userId);
    await expect(
      page.getByRole('button', { name: 'E2E Unassigned work', exact: true })
    ).toHaveCount(0);
    const browserMember = await page
      .context()
      .browser()!
      .newContext({ extraHTTPHeaders: await authHeaders(MEMBER_EMAIL), locale: 'en-GB' });
    try {
      const memberPage = await browserMember.newPage();
      await memberPage.goto(
        `http://127.0.0.1:${process.env.PT_E2E_PORT ?? '4300'}/projects/${project.id}`
      );
      await expect(memberPage.getByRole('button', { name: task.title, exact: true })).toBeVisible();
      await expect(
        memberPage.getByRole('link', { name: 'Administration', exact: true })
      ).toHaveCount(0);
      await expect(memberPage.getByRole('button', { name: 'Project members' })).toHaveCount(0);
    } finally {
      await browserMember.close();
    }
    // Deactivation applies on the very next signed request and is persisted.
    await page.goto('/admin/users');
    await page.getByRole('switch', { name: `Active ${MEMBER_EMAIL}` }).click();
    await expect.poll(async () => (await member.get('/api/context')).status()).toBe(403);
    await page.getByRole('switch', { name: `Active ${MEMBER_EMAIL}` }).click();
    await expect.poll(async () => (await member.get('/api/context')).status()).toBe(200);
    const users = (await (await request.get('/api/users')).json()) as User[];
    expect(users.find((u) => u.id === memberId)?.projectIds).toContain(project.id);
    await page.goto(`/projects/${project.id}`);
    await page.getByRole('button', { name: 'Project members' }).click();
    await expect(
      page.getByRole('dialog').getByRole('heading', { name: 'Project members', level: 2 })
    ).toBeVisible();
    const projectDialog = page.getByRole('dialog');
    const access = projectDialog.getByRole('region', { name: 'Who has access', exact: true });
    const memberUser = users.find((user) => user.id === memberId)!;
    const memberRow = access.getByRole('listitem').filter({ hasText: MEMBER_EMAIL });
    const adminRow = access.getByRole('listitem').filter({ hasText: 'e2e-admin@example.test' });
    await expect(memberRow.getByText('Member', { exact: true })).toBeVisible();
    await expect(adminRow.getByText('Admin', { exact: true })).toBeVisible();
    await expect(adminRow.getByRole('button')).toHaveCount(0);
    await expect(access.locator('[data-avatar-user-id]')).toHaveCount(
      await access.getByRole('listitem').count()
    );
    const expectedNames = [
      ...users.filter((user) => user.isAdmin && user.isActive),
      ...users.filter((user) => !user.isAdmin && user.projectIds?.includes(project.id)),
    ].sort(
      (a, b) =>
        Number(b.isAdmin) - Number(a.isAdmin) ||
        a.name.localeCompare(b.name) ||
        a.email.localeCompare(b.email)
    );
    expect(
      await access
        .locator('[data-avatar-user-id]')
        .evaluateAll((avatars) =>
          avatars.map((avatar) => avatar.getAttribute('data-avatar-user-id'))
        )
    ).toEqual(expectedNames.map((user) => user.id));
    // Check the same controls at 360px in dark mode before exercising the mutations.
    await page.setViewportSize({ width: 360, height: 800 });
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    await expect(
      projectDialog.getByRole('combobox', { name: 'Add users to this project' })
    ).toBeVisible();
    expect(
      await projectDialog.evaluate((element) => element.scrollWidth <= element.clientWidth)
    ).toBe(true);
    await request.patch(`/api/tasks/${task.id}`, { data: { assigneeIds: [memberId] } });
    await memberRow.getByRole('button', { name: `Remove ${MEMBER_EMAIL} from project` }).click();
    const confirmation = page.getByRole('alertdialog');
    await expect(
      confirmation.getByRole('heading', { name: `Remove ${memberUser.name}?`, exact: true })
    ).toBeVisible();
    await expect(confirmation).toContainText(
      `${memberUser.name} will lose access to this project and their assignments in this project will be deleted.`
    );
    await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(memberRow).toBeVisible();
    expect(
      ((await (await request.get(`/api/tasks/${task.id}`)).json()) as TaskDetail).assigneeIds
    ).toEqual([memberId]);
    await memberRow.getByRole('button', { name: `Remove ${MEMBER_EMAIL} from project` }).click();
    await confirmation.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(confirmation).toHaveCount(0);
    await expect(memberRow).toHaveCount(0);
    await page.setViewportSize({ width: 1512, height: 1100 });
    await page.evaluate(() => document.documentElement.classList.remove('dark'));
    expect(
      ((await (await request.get(`/api/tasks/${task.id}`)).json()) as TaskDetail).assigneeIds
    ).toEqual([]);
    expect((await member.get(`/api/tasks/${task.id}`)).status()).toBe(404);
    await page.keyboard.press('Escape');
    await page.goto(`/projects/${project.id}/lists/${list.id}`);
    await page.getByRole('button', { name: `Assignees ${task.title}`, exact: true }).click();
    await expect(page.getByRole('option').filter({ hasText: MEMBER_EMAIL })).toHaveCount(0);
    await expect(
      page.getByRole('option').filter({ hasText: 'e2e-admin@example.test' })
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await page.goto(`/projects/${project.id}`);
    await page.getByRole('button', { name: 'Project members', exact: true }).click();
    await projectDialog.getByRole('combobox', { name: 'Add users to this project' }).click();
    await page.getByPlaceholder('Search people…').fill(MEMBER_EMAIL);
    await page.getByRole('option').filter({ hasText: MEMBER_EMAIL }).click();
    await projectDialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(memberRow).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Project members', exact: true }).click();
    await expect(memberRow).toBeVisible();
    expect((await member.get(`/api/tasks/${task.id}`)).status()).toBe(200);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: `Assignees ${task.title}`, exact: true }).click();
    const memberOption = page.getByRole('option').filter({ hasText: MEMBER_EMAIL });
    await expect(memberOption).toBeVisible();
    // Access can be revoked after the picker loaded: surface the actual API error.
    await request.put(`/api/users/${memberId}/memberships`, { data: { projectIds: [] } });
    await memberOption.click();
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: 'The assignee is not a member of this project.' })
        .first()
    ).toBeVisible();
    expect(
      ((await (await request.get(`/api/tasks/${task.id}`)).json()) as TaskDetail).assigneeIds
    ).toEqual([]);
  } finally {
    const users = (await (await request.get('/api/users')).json()) as User[];
    const u = users.find((u) => u.email === MEMBER_EMAIL);
    if (u) {
      await request.patch(`/api/users/${u.id}`, { data: { isActive: true } });
      await request.put(`/api/users/${u.id}/memberships`, { data: { projectIds: [] } });
    }
    if (projectId)
      expect((await request.post(`/api/projects/${projectId}/archive`)).ok()).toBeTruthy();
    await member.dispose();
  }
});
