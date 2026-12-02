import { test, expect, chooseOption, accountItem } from './ui';
test('M7: initial language sync and preference saves are serialized while controls remain disabled', async ({
  page,
  request,
}) => {
  const initial = await (await request.get('/api/users/me/notifications')).json();
  let releaseLanguage = () => {};
  const gate = new Promise<void>((resolve) => {
    releaseLanguage = resolve;
  });
  const writes: unknown[] = [];
  try {
    expect(
      (
        await request.patch('/api/users/me/notifications', {
          data: { taskEmailMode: 'assigned', dueReminders: true, language: 'it' },
        })
      ).ok()
    ).toBeTruthy();
    await page.route('**/api/users/me/notifications', async (route) => {
      if (route.request().method() === 'PATCH') {
        const body: unknown = route.request().postDataJSON();
        writes.push(body);
        if (writes.length === 1) await gate;
      }
      await route.continue();
    });
    await page.goto('/admin/users');
    await expect(page.getByRole('heading', { name: 'Administration', exact: true })).toBeVisible();
    await accountItem(page, 'Settings');
    await page.getByRole('button', { name: 'User menu', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Language', exact: true })).toHaveAttribute(
      'data-disabled',
      ''
    );
    await page.keyboard.press('Escape');
    await chooseOption(page.getByRole('combobox', { name: 'Task emails', exact: true }), 'all');
    await page.getByRole('checkbox', { name: 'Due date reminders', exact: true }).uncheck();
    await page.getByRole('button', { name: 'Save settings', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Task emails', exact: true })).toBeDisabled();
    await expect(
      page.getByRole('checkbox', { name: 'Due date reminders', exact: true })
    ).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Saving…', exact: true })).toBeDisabled();
    expect(writes).toEqual([{ language: 'en' }]);
    releaseLanguage();
    await expect(page.getByRole('status')).toHaveText('Settings saved');
    expect(writes).toEqual([{ language: 'en' }, { taskEmailMode: 'all', dueReminders: false }]);
    expect(await (await request.get('/api/users/me/notifications')).json()).toEqual({
      taskEmailMode: 'all',
      dueReminders: false,
      language: 'en',
    });
    await accountItem(page, 'Administration');
    const context = (await (await request.get('/api/context')).json()) as { userId: string };
    const users = (await (await request.get('/api/users')).json()) as {
      id: string;
      email: string;
    }[];
    const user = users.find((user) => user.id === context.userId)!;
    await expect(page.getByRole('row').filter({ hasText: user.email })).toContainText(
      'All tasks in my projects'
    );
  } finally {
    releaseLanguage();
    await request.patch('/api/users/me/notifications', { data: initial });
  }
});
test('M7: preferences persist, errors retain edits, language is saved and admin schedule shows sources', async ({
  page,
  request,
}) => {
  const initial = await (await request.get('/api/users/me/notifications')).json();
  const schedule = await (await request.get('/api/admin/system-settings')).json();
  try {
    await page.goto('/');
    await accountItem(page, 'Settings');
    await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();
    await chooseOption(page.getByRole('combobox', { name: 'Task emails', exact: true }), 'all');
    await page.getByRole('checkbox', { name: 'Due date reminders', exact: true }).uncheck();
    await page.route('**/api/users/me/notifications', async (route) => {
      if (route.request().method() === 'PATCH')
        await route.fulfill({
          status: 503,
          json: { errorCode: 'UNEXPECTED_ERROR', message: 'Fixture error' },
        });
      else await route.continue();
    });
    await page.getByRole('button', { name: 'Save settings', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Task emails' })).toContainText(
      'All tasks in my projects'
    );
    await page.unroute('**/api/users/me/notifications');
    await page.getByRole('button', { name: 'Save settings', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Settings saved');
    await page.reload();
    await expect(page.getByRole('combobox', { name: 'Task emails' })).toContainText(
      'All tasks in my projects'
    );
    await expect(page.getByRole('checkbox', { name: 'Due date reminders' })).not.toBeChecked();
    await accountItem(page, 'Language');
    await page.getByRole('menuitemradio', { name: 'Italiano', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Notifiche', exact: true })).toBeVisible();
    expect((await (await request.get('/api/users/me/notifications')).json()).language).toBe('it');
    await page.goto('/admin/system-settings');
    await expect(page.getByRole('heading', { name: 'Impostazioni di sistema' })).toBeVisible();
    await page.getByLabel('Orario', { exact: true }).fill('08:45');
    await page.getByLabel('Giorni prima della scadenza (separati da virgole)').fill('3, 1, 0');
    await page.getByRole('button', { name: 'Salva impostazioni', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Impostazioni salvate');
    await expect(page.getByText('08:45 · Valore personalizzato nel database')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Orario', { exact: true })).toHaveValue('08:45');
    await page.getByRole('button', { name: 'Ripristina predefiniti da ambiente' }).click();
    await expect(page.getByText('07:00 · Predefinito da ambiente')).toBeVisible();
  } finally {
    await request.patch('/api/users/me/notifications', { data: initial });
    await request.put('/api/admin/system-settings', {
      data: {
        time: schedule.time.source === 'db' ? schedule.time.value : null,
        daysBefore: schedule.daysBefore.source === 'db' ? schedule.daysBefore.value : null,
      },
    });
  }
});
