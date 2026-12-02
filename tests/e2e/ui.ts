import { test as base, expect, type Locator, type Page } from '@playwright/test';
export { expect };
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('panda-locale')) localStorage.setItem('panda-locale', 'en');
    });
    await use(page);
  },
});
export async function chooseOption(locator: Locator, value: string | { label: string }) {
  await locator.click();
  await (
    typeof value === 'string'
      ? locator.page().locator(`[role="option"][data-value=${JSON.stringify(value)}]`)
      : locator.page().getByRole('option', { name: value.label, exact: true })
  ).click();
}
export async function control(page: Page, name: string) {
  if (['Language', 'Theme', 'Appearance'].includes(name)) {
    await accountItem(page, name === 'Theme' ? 'Appearance' : name);
    return;
  }
  let button = page.getByRole('button', { name, exact: true }).first();
  const parent = ['Columns', 'Save view', 'Reset view'].includes(name)
    ? 'Customize view'
    : ['Manage statuses', 'Fields', 'Manage tags'].includes(name) ||
        name.startsWith('Archive list ')
      ? 'List actions'
      : undefined;
  if (parent && !(await button.isVisible())) {
    const popover = page.locator('[data-slot="popover-content"]');
    if (await popover.isVisible()) {
      await page.keyboard.press('Escape');
      await expect(popover).toHaveCount(0);
    }
    await page.getByRole('button', { name: parent, exact: true }).first().click();
    button = page.getByRole('button', { name, exact: true }).first();
  }
  await button.click();
  if (['Save view', 'Reset view'].includes(name)) await closeView(page);
}
export async function searchInput(page: Page, name: string) {
  const input = page.getByRole('textbox', { name, exact: true });
  if (!(await input.isVisible())) await control(page, 'Search');
  return input;
}
export async function assigneeFilter(page: Page, id: string) {
  await control(page, 'Assignees');
  const panel = page.getByRole('dialog', { name: 'Assignees', exact: true });
  await panel.getByRole('button', { name: 'All', exact: true }).click();
  if (id) await panel.locator(`[data-member-id="${id}"]`).getByRole('checkbox').check();
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
}
export async function expectAssignee(page: Page, id: string) {
  await control(page, 'Assignees');
  const panel = page.getByRole('dialog', { name: 'Assignees', exact: true });
  await expect(panel.locator(`[data-member-id="${id}"]`).getByRole('checkbox')).toBeChecked();
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
}

export async function closeView(page: Page) {
  const panel = page.getByRole('dialog', { name: 'Customize view', exact: true });
  if (await panel.isVisible())
    await panel.getByRole('button', { name: 'Close', exact: true }).click();
}

export async function accountItem(page: Page, name: string) {
  const item = page.getByRole('menuitem', { name, exact: true });
  if (!(await item.isVisible()))
    await page.getByRole('button', { name: 'User menu', exact: true }).click();
  await item.click();
}
export async function sortTags(page: Page, direction: 'asc' | 'desc' | '') {
  const sortPanel = page.getByRole('dialog', { name: 'Sort', exact: true });
  if (!(await sortPanel.isVisible())) {
    if (!(await page.getByRole('dialog', { name: 'Customize view', exact: true }).isVisible()))
      await control(page, 'Customize view');
    await page.getByRole('button', { name: 'Sort', exact: true }).click();
  }
  if (!direction)
    await sortPanel.getByRole('button', { name: 'Manual order', exact: true }).click();
  else {
    await sortPanel.getByRole('button', { name: 'Tags', exact: true }).click();
    await page
      .getByRole('menuitem', {
        name: direction === 'asc' ? 'Ascending' : 'Descending',
        exact: true,
      })
      .click();
  }
  await sortPanel.getByRole('button', { name: 'Close', exact: true }).click();
}

export async function editDescription(scope: Page | Locator) {
  const preview = scope.getByRole('button', { name: 'Task description', exact: true });
  const editor = scope.getByRole('textbox', { name: 'Task description', exact: true });
  await expect(preview.or(editor)).toBeVisible();
  if (await preview.isVisible()) await preview.click();
  return editor;
}
export async function addTaskInput(scope: Page | Locator, name: string) {
  await scope.getByRole('button', { name: `Add task in ${name}`, exact: true }).click();
  return scope.getByRole('textbox', { name: `Add task in ${name}`, exact: true });
}
