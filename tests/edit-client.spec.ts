import { test, expect } from '@playwright/test';
import { ClientsPage, EditClientPopup, blockClientWrites, isClientWrite, uniqueName } from './clients.page';

/**
 * Edit Client – row ⋮ menu → "Edit Client" on /clients (staging).
 *
 * Each test creates its own "PW Edit …" client first and archives it at the end.
 * Negative tests block the update request, so a validation bug can't change data.
 */

test.describe('Edit Client', () => {
  let clients: ClientsPage;
  let edit: EditClientPopup;
  let name: string;
  let currentName: string; // follows renames, for clean-up
  const website = 'https://pw-edit.example.com';

  test.beforeEach(async ({ page }) => {
    clients = new ClientsPage(page);
    edit = new EditClientPopup(page);
    name = uniqueName('PW Edit');
    currentName = name;
    await clients.goto();
    await clients.createClient(name, { website });
  });

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await clients.goto();
    if (await clients.link(currentName).count()) await clients.archiveClient(currentName).catch(() => {});
  });

  // ---------- popup layout & closing ----------

  test('opens pre-filled with the client details and all sections', async () => {
    await edit.open(clients, name);
    await expect(edit.name).toHaveValue(name);
    await expect(edit.website).toHaveValue(website);
    await expect(edit.industry).toBeVisible();
    await expect(edit.location).toBeVisible();
    await expect(edit.address).toBeVisible();
    for (const s of ['Details', 'Description', 'Stage', 'Ownership', 'Visibility', 'Configuration'] as const) {
      await expect(edit.section(s)).toBeVisible();
    }
    await expect(edit.update).toBeVisible();
    await expect(edit.cancel).toBeVisible();
  });

  test('each section opens its content', async () => {
    await edit.open(clients, name);

    await edit.section('Description').click();
    await expect(edit.description).toBeVisible();

    await edit.section('Stage').click();
    await expect(edit.dialog.getByText('Cold Call/Email')).toBeVisible();

    await edit.section('Ownership').click();
    await expect(edit.dialog.locator('mat-radio-button').first()).toBeVisible();

    await edit.section('Visibility').click();
    for (const v of ['Public', 'Private', 'Confidential'] as const) {
      await expect(edit.visibilityOption(v)).toBeVisible();
    }

    await edit.section('Configuration').click();
    await expect(edit.dialog.getByText('Job Board Configuration')).toBeVisible();

    await edit.section('Details').click();
    await expect(edit.name).toBeVisible();
  });

  test('Cancel discards changes', async () => {
    await edit.open(clients, name);
    await edit.name.fill(`${name} CHANGED`);
    await edit.website.fill('https://changed.example.com');
    await edit.cancel.click();
    await expect(edit.dialog).toBeHidden();

    await expect(clients.link(name)).toBeVisible();
    await expect(clients.link(`${name} CHANGED`)).toHaveCount(0);

    await edit.open(clients, name);
    await expect(edit.website).toHaveValue(website);
    await edit.cancel.click();
  });

  test('X icon closes without saving', async () => {
    await edit.open(clients, name);
    await edit.name.fill(`${name} CHANGED`);
    await edit.closeX.click();
    await expect(edit.dialog).toBeHidden();
    await expect(clients.link(name)).toBeVisible();
  });

  // ---------- validation (updates are blocked) ----------

  test('clearing Client Name shows the mandatory error and does not update', async ({ page }) => {
    const writes = await blockClientWrites(page);
    await edit.open(clients, name);
    await edit.name.fill('');
    await edit.update.click();
    await expect(edit.nameRequired).toBeVisible();
    await expect(edit.dialog).toBeVisible();
    expect(writes.count).toBe(0);
  });

  test('invalid website shows "Invalid website" and does not update', async ({ page }) => {
    const writes = await blockClientWrites(page);
    await edit.open(clients, name);
    await edit.website.fill('not a url');
    await edit.name.click();
    await expect(edit.invalidWebsite).toBeVisible();
    await edit.update.click();
    await expect(edit.dialog).toBeVisible();
    expect(writes.count).toBe(0);
  });

  test('spaces-only Client Name is rejected', async ({ page }) => {
    // The Create form accepted "   " on 30 Nov 2026 – this may fail too (possible bug).
    const writes = await blockClientWrites(page);
    await edit.open(clients, name);
    await edit.name.fill('   ');
    await edit.update.click();
    await expect(edit.nameRequired).toBeVisible();
    expect(writes.count).toBe(0);
  });

  // ---------- saving ----------

  test('renaming a client updates the grid', async ({ page }) => {
    const newName = `${name} Renamed`;
    await edit.open(clients, name);
    await edit.name.fill(newName);

    const updated = page.waitForResponse((r) => isClientWrite(r.request()), { timeout: 30_000 });
    await edit.update.click();
    const response = await updated;
    expect(response.ok(), `update client API ${response.url()}`).toBeTruthy();
    currentName = newName;

    await expect(edit.dialog).toBeHidden();
    await clients.goto();
    await expect(clients.link(newName)).toBeVisible({ timeout: 30_000 });
    await expect(clients.link(name)).toHaveCount(0);
  });

  test('updated website is saved', async () => {
    await edit.open(clients, name);
    await edit.website.fill('https://updated.example.com');
    await edit.update.click();
    await expect(edit.dialog).toBeHidden({ timeout: 30_000 });

    await clients.goto();
    await edit.open(clients, name);
    await expect(edit.website).toHaveValue('https://updated.example.com');
    await edit.cancel.click();
  });

  test('updated description is saved', async () => {
    await edit.open(clients, name);
    await edit.section('Description').click();
    await edit.description.click();
    await edit.description.pressSequentially('Edited by Playwright');
    await edit.update.click();
    await expect(edit.dialog).toBeHidden({ timeout: 30_000 });

    await clients.goto();
    await edit.open(clients, name);
    await edit.section('Description').click();
    await expect(edit.description).toContainText('Edited by Playwright');
    await edit.cancel.click();
  });

  test('changing Visibility to Private is saved', async () => {
    await edit.open(clients, name);
    await edit.section('Visibility').click();
    await edit.visibilityOption('Private').click();
    await expect(edit.visibilityOption('Private').locator('input[type="radio"]')).toBeChecked();
    await edit.update.click();
    await expect(edit.dialog).toBeHidden({ timeout: 30_000 });

    await clients.goto();
    await edit.open(clients, name);
    await edit.section('Visibility').click();
    await expect(edit.visibilityOption('Private').locator('input[type="radio"]')).toBeChecked();
    await edit.cancel.click();
  });
});
