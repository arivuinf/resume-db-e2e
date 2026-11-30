import { test, expect } from '@playwright/test';
import { ClientsPage, CreateClientPopup, blockClientWrites, isClientWrite, uniqueName } from './clients.page';

/**
 * Add Client – "Create Client" popup on /clients (staging).
 *
 * Tests that save create a "PW Client …" client and archive it again at the end.
 * Negative tests block the save request, so a validation bug can't leave junk clients behind.
 */

test.describe('Add Client', () => {
  let clients: ClientsPage;
  let popup: CreateClientPopup;
  const toCleanUp: string[] = [];

  test.beforeEach(async ({ page }) => {
    clients = new ClientsPage(page);
    popup = new CreateClientPopup(page);
    await clients.goto();
    await clients.addClientBtn.click();
    await expect(popup.dialog).toBeVisible();
  });

  test.afterEach(async ({ page }) => {
    while (toCleanUp.length) {
      const name = toCleanUp.pop()!;
      await clients.goto();
      if (await clients.link(name).count()) await clients.archiveClient(name).catch(() => {});
    }
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  // ---------- popup layout & closing ----------

  test('opens with title, fields and buttons', async () => {
    await expect(popup.title).toBeVisible();
    await expect(popup.name).toBeEmpty();
    await expect(popup.name).toHaveAttribute('required', '');
    await expect(popup.website).toBeVisible();
    await expect(popup.location).toBeVisible();
    await expect(popup.notes).toBeVisible();
    await expect(popup.logoInput).toBeAttached();
    await expect(popup.save).toBeVisible();
    await expect(popup.cancel).toBeVisible();
    await expect(popup.closeX).toBeVisible();
  });

  test('Cancel closes the popup without creating a client', async () => {
    const name = uniqueName('PW Cancelled');
    await popup.name.fill(name);
    await popup.cancel.click();
    await expect(popup.dialog).toBeHidden();
    await expect(clients.link(name)).toHaveCount(0);
  });

  test('X icon closes the popup', async () => {
    await popup.name.fill('Closed with X');
    await popup.closeX.click();
    await expect(popup.dialog).toBeHidden();
  });

  test('Escape does not close the popup', async ({ page }) => {
    await popup.name.fill('Still here');
    await page.keyboard.press('Escape');
    await expect(popup.dialog).toBeVisible();
    await expect(popup.name).toHaveValue('Still here');
  });

  test('reopening after Cancel shows an empty form', async () => {
    await popup.name.fill('Leftover name');
    await popup.website.fill('https://leftover.example.com');
    await popup.cancel.click();
    await expect(popup.dialog).toBeHidden();

    await clients.addClientBtn.click();
    await expect(popup.dialog).toBeVisible();
    await expect(popup.name).toBeEmpty();
    await expect(popup.website).toBeEmpty();
  });

  // ---------- validation (saves are blocked) ----------

  test('empty Client Name shows the mandatory error and sends nothing', async ({ page }) => {
    const writes = await blockClientWrites(page);
    await popup.save.click();
    await expect(popup.nameRequired).toBeVisible();
    await expect(popup.dialog).toBeVisible();
    expect(writes.count).toBe(0);
  });

  test('mandatory error clears once a name is typed', async () => {
    await popup.save.click();
    await expect(popup.nameRequired).toBeVisible();
    await popup.name.fill('Some Client');
    await expect(popup.nameRequired).toBeHidden();
  });

  test('spaces-only Client Name is rejected', async ({ page }) => {
    // On 30 Nov 2026 the form treated "   " as a valid name – this test may fail (possible bug).
    const writes = await blockClientWrites(page);
    await popup.name.fill('   ');
    await popup.save.click();
    await expect(popup.nameRequired).toBeVisible();
    expect(writes.count, 'save request sent for a blank name').toBe(0);
  });

  test('invalid website shows "Invalid website" and does not save', async ({ page }) => {
    const writes = await blockClientWrites(page);
    await popup.name.fill('Bad Website Co');
    await popup.website.fill('not a url');
    await popup.name.click(); // blur website
    await expect(popup.invalidWebsite).toBeVisible();

    await popup.save.click();
    await expect(popup.dialog).toBeVisible();
    expect(writes.count, 'save request sent with an invalid website').toBe(0);
  });

  test('valid website clears the "Invalid website" error', async () => {
    await popup.website.fill('not a url');
    await popup.name.click();
    await expect(popup.invalidWebsite).toBeVisible();

    await popup.website.fill('https://www.example.com');
    await popup.name.click();
    await expect(popup.invalidWebsite).toBeHidden();
  });

  test('Client Name is limited to 255 characters', async () => {
    await popup.name.fill('A'.repeat(300));
    await expect(popup.name).toHaveAttribute('maxlength', '255');
    expect((await popup.name.inputValue()).length).toBeLessThanOrEqual(255);
  });

  // ---------- saving (creates real clients, archived afterwards) ----------

  test('saves a client and shows it in the grid after reload', async ({ page }) => {
    const name = uniqueName('PW Client');
    toCleanUp.push(name);
    await popup.name.fill(name);
    await popup.website.fill('https://pw-client.example.com');
    await popup.notes.click();
    await popup.notes.pressSequentially('Created by Playwright');

    const created = page.waitForResponse((r) => isClientWrite(r.request()), { timeout: 30_000 });
    await popup.save.click();
    const response = await created;
    expect(response.ok(), `create client API ${response.url()}`).toBeTruthy();

    await expect(popup.dialog).toBeHidden();
    await clients.goto();
    await expect(clients.link(name)).toBeVisible({ timeout: 30_000 });
  });

  test('saved website and notes show when the client is edited', async ({ page }) => {
    const name = uniqueName('PW Client');
    toCleanUp.push(name);
    await popup.name.fill(name);
    await popup.website.fill('https://pw-saved.example.com');
    await popup.notes.click();
    await popup.notes.pressSequentially('Saved notes text');
    await popup.save.click();
    await expect(popup.dialog).toBeHidden({ timeout: 30_000 });

    await clients.goto();
    await clients.openRowMenu(name);
    await clients.menuItem('Edit Client').click();
    const edit = page.locator('mat-dialog-container').filter({ hasText: 'Edit Client' });
    await expect(edit.locator('input[formcontrolname="clientwebsite"]')).toHaveValue('https://pw-saved.example.com');
    await edit.getByRole('button', { name: 'Description', exact: true }).click();
    await expect(edit.locator('kendo-editor .ProseMirror')).toContainText('Saved notes text');
    await edit.getByRole('button', { name: 'Cancel', exact: true }).click();
  });

  test('double-clicking Save creates only one client', async ({ page }) => {
    const name = uniqueName('PW Double');
    toCleanUp.push(name);
    let writes = 0;
    page.on('request', (r) => { if (isClientWrite(r)) writes++; });

    await popup.name.fill(name);
    await popup.save.dblclick();
    await expect(popup.dialog).toBeHidden({ timeout: 30_000 });

    await clients.goto();
    await expect(clients.link(name).first()).toBeVisible({ timeout: 30_000 });
    expect(writes, 'create-client requests').toBe(1);
    await expect(clients.link(name)).toHaveCount(1);
  });
});
