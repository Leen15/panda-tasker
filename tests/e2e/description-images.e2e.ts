import { test, expect, editDescription } from './ui';

test('pastes and drops description images as persisted task attachments and removes failed uploads', async ({
  page,
  request,
}) => {
  const project = await (
    await request.post('/api/projects', { data: { name: `E2E Images ${Date.now()}` } })
  ).json();
  try {
    const list = await (
      await request.post('/api/lists', { data: { projectId: project.id, name: 'Images' } })
    ).json();
    const task = await (
      await request.post('/api/tasks', { data: { listId: list.id, title: 'Inline images' } })
    ).json();
    await page.goto(`/tasks/${task.id}`);
    for (const kind of ['paste', 'drop']) {
      const editor = await editDescription(page);
      await editor.evaluate((element, kind) => {
        const bytes = Uint8Array.from(
          atob(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1WQAAAAASUVORK5CYII='
          ),
          (c) => c.charCodeAt(0)
        );
        const data = new DataTransfer();
        data.items.add(new File([bytes], `${kind}.png`, { type: 'image/png' }));
        element.dispatchEvent(
          kind === 'paste'
            ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
            : new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })
        );
      }, kind);
      await expect(editor.locator('img')).toHaveCount(kind === 'paste' ? 1 : 2);
      if (kind === 'paste') {
        await editor.press('ControlOrMeta+z');
        await expect(editor.locator('img')).toHaveCount(0);
        await expect(editor.locator('[data-upload-placeholder]')).toHaveCount(0);
        await editor.press('ControlOrMeta+Shift+z');
        await expect(editor.locator('img')).toHaveCount(1);
      }
    }
    await page.getByRole('heading', { name: 'Attachments', exact: false }).click();
    await expect
      .poll(async () => (await (await request.get(`/api/tasks/${task.id}`)).json()).description)
      .toContain('drop.png');
    await page.reload();
    await expect(page.locator('.rich-text img')).toHaveCount(2);
    expect(await (await request.get(`/api/tasks/${task.id}/attachments`)).json()).toHaveLength(2);
    await page.route(`**/api/tasks/${task.id}/attachments?*`, (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ errorCode: 'ATTACHMENT_STORAGE_ERROR' }),
      })
    );
    const editor = await editDescription(page);
    await editor.evaluate((element) => {
      const data = new DataTransfer();
      data.items.add(new File(['x'], 'failure.png', { type: 'image/png' }));
      element.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
      );
    });
    await expect(page.locator('[data-description-editor] [role="alert"]')).toBeVisible();
    await expect(editor.locator('[data-upload-placeholder]')).toHaveCount(0);
    await expect(editor.locator('img')).toHaveCount(2);
    await page.unroute(`**/api/tasks/${task.id}/attachments?*`);
    let releaseUpload = () => {};
    const uploadGate = new Promise<void>((resolve) => {
      releaseUpload = resolve;
    });
    let uploadStarted = () => {};
    const started = new Promise<void>((resolve) => {
      uploadStarted = resolve;
    });
    await page.route(`**/api/tasks/${task.id}/attachments?*`, async (route) => {
      uploadStarted();
      await uploadGate;
      await route.continue();
    });
    await editor.evaluate((element) => {
      const data = new DataTransfer();
      data.items.add(new File(['x'], 'navigation.png', { type: 'image/png' }));
      element.dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        })
      );
    });
    await started;
    try {
      await page.locator('a[href="/"]').first().click();
      await expect(page).toHaveURL(new RegExp(`/tasks/${task.id}$`));
    } finally {
      releaseUpload();
    }
    await expect(page).toHaveURL('/');
    await expect
      .poll(async () => (await (await request.get(`/api/tasks/${task.id}`)).json()).description)
      .toContain('navigation.png');
  } finally {
    await request.post(`/api/projects/${project.id}/archive`);
  }
});
