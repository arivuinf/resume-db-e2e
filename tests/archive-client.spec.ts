import { test, expect } from '@playwright/test';
import { ArchiveConfirm, ClientsPage, isClientWrite, uniqueName } from './clients.page';

/**
 * Archive Client – row ⋮ menu → "Archive" → "Archive confirmation" (Yes / No) on /clients (staging).
 * Archived clients only show with the "Show Archived" switch on, where the menu offers "Unarchive".
 *
 * Each test creates its own "PW Archive …" client; anything left active is archived at the end.
 */

test.describe('Archive Client', () => {
  let clients: ClientsPage;
  let confirm: ArchiveConfirm;
  let name: string;

  test.beforeEach(async ({ page }) => {
    clients = new ClientsPage(page);
    confirm = new ArchiveConfirm(page);
    name = uniqueName('PW Archive');
    await clients.goto();
    await clients.createClient(name);
  });

  test.afterEach(async () => {
    await clients.goto();
    if (await clients.link(name).count()) await clients.archiveClient(name).catch(() => {});
  });

  async function openArchive() {
    await clients.openRowMenu(name);
    await clients.menuItem('Archive').click();
    await expect(confirm.dialog).toBeVisible();
  }

  test('row menu offers Edit Client and Archive', async () => {
    await clients.openRowMenu(name);
    await expect(clients.menuItem('Edit Client')).toBeVisible();
    await expect(clients.menuItem('Archive')).toBeVisible();
  });

  test('Archive asks for confirmation with Yes / No and a warning', async () => {
    await openArchive();
    await expect(confirm.dialog.getByText('Archive confirmation')).toBeVisible();
    await expect(confirm.message).toBeVisible();
    await expect(confirm.dialog).toContainText(
      'All related Jobs, Activities, Revenues, and Job Requisitions will be hidden from the app',
    );
    await expect(confirm.yes).toBeVisible();
    await expect(confirm.no).toBeVisible();
    await confirm.no.click();
  });

  test('confirmation message names the client', async () => {
    // KNOWN BUG (30 Nov 2026): message reads "Are you sure you want to archive ?" – the name is missing.
    await openArchive();
    await expect(confirm.message).toContainText(name);
    await confirm.no.click();
  });

  test('No keeps the client active and sends nothing', async ({ page }) => {
    let writes = 0;
    page.on('request', (r) => { if (isClientWrite(r)) writes++; });

    await openArchive();
    await confirm.no.click();
    await expect(confirm.dialog).toBeHidden();

    await clients.goto();
    await expect(clients.link(name)).toBeVisible();
    expect(writes, 'archive request sent after No').toBe(0);
  });

  test('Yes removes the client from the active list', async ({ page }) => {
    await openArchive();
    const archived = page.waitForResponse((r) => isClientWrite(r.request()), { timeout: 30_000 });
    await confirm.yes.click();
    const response = await archived;
    expect(response.ok(), `archive API ${response.url()}`).toBeTruthy();

    await expect(confirm.dialog).toBeHidden();
    await expect(clients.link(name)).toHaveCount(0, { timeout: 30_000 });

    await clients.goto(); // still gone after reload
    await expect(clients.link(name)).toHaveCount(0);
  });

  test('archived client shows under "Show Archived" only', async () => {
    await clients.archiveClient(name);

    await clients.setShowArchived(true);
    await expect(clients.link(name)).toBeVisible({ timeout: 30_000 });

    await clients.setShowArchived(false);
    await expect(clients.link(name)).toHaveCount(0);
  });

  test('archived client menu offers Unarchive instead of Archive', async () => {
    await clients.archiveClient(name);
    await clients.setShowArchived(true);

    await clients.openRowMenu(name);
    await expect(clients.menuItem('Unarchive')).toBeVisible();
    await expect(clients.menuItem('Archive')).toHaveCount(0);
  });

  test('Unarchive brings the client back to the active list', async ({ page }) => {
    await clients.archiveClient(name);
    await clients.setShowArchived(true);

    await clients.openRowMenu(name);
    await clients.menuItem('Unarchive').click();
    // Accept a confirmation if the app shows one
    const yes = page.locator('mat-dialog-container').getByRole('button', { name: 'Yes', exact: true });
    if (await yes.isVisible({ timeout: 3_000 }).catch(() => false)) await yes.click();
    await expect(clients.link(name)).toHaveCount(0, { timeout: 30_000 });

    await clients.setShowArchived(false);
    await expect(clients.link(name)).toBeVisible({ timeout: 30_000 });
    // afterEach archives it again
  });

  test('archived client is not offered when searching active clients', async ({ page }) => {
    await clients.archiveClient(name);
    await page.getByPlaceholder('Search by Name, Job, Email or Client').fill(name);
    await page.waitForTimeout(2_000); // let the search suggestions load
    await expect(page.getByText(name, { exact: true })).toHaveCount(0);
  });
});
