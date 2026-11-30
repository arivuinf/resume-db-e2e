import { expect, type Locator, type Page, type Request } from '@playwright/test';

/**
 * Page objects for /clients (Add / Edit / Archive client).
 * Selectors checked on staging, 30 Nov 2026.
 */

export const uniqueName = (prefix: string) => `${prefix} ${Date.now()}`;

/** A write (create / update / archive) to a client API – not the list/summary/count reads. */
export function isClientWrite(req: Request): boolean {
  return (
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method()) &&
    /\/api\/.*client/i.test(req.url()) &&
    !/summary|count|\/get/i.test(req.url())
  );
}

/**
 * Block client writes for negative tests, so a validation bug can't create junk data on staging.
 * Returns a counter of how many writes the app tried to send.
 */
export async function blockClientWrites(page: Page): Promise<{ count: number }> {
  const attempts = { count: 0 };
  await page.route('**/api/**', (route) => {
    if (isClientWrite(route.request())) {
      attempts.count++;
      return route.abort();
    }
    return route.continue();
  });
  return attempts;
}

export class ClientsPage {
  readonly addClientBtn: Locator;
  readonly showArchived: Locator;

  constructor(readonly page: Page) {
    this.addClientBtn = page.getByRole('button', { name: 'Add Client' });
    this.showArchived = page.getByRole('switch', { name: 'Show Archived' });
  }

  async goto() {
    await this.page.goto('/clients');
    await expect(this.addClientBtn).toBeVisible({ timeout: 30_000 });
  }

  /** Client names in the grid are links. */
  link(name: string): Locator {
    return this.page.getByRole('link', { name, exact: true });
  }

  row(name: string): Locator {
    return this.page.getByRole('row').filter({ has: this.link(name) });
  }

  /** Opens the ⋮ menu on a client's row. Items: "Edit Client", "Archive" (or "Unarchive" when archived). */
  async openRowMenu(name: string) {
    await this.row(name).locator('mat-icon.mat-mdc-menu-trigger').click();
    await expect(this.page.getByRole('menuitem').first()).toBeVisible();
  }

  menuItem(label: 'Edit Client' | 'Archive' | 'Unarchive'): Locator {
    // Items carry an icon ligature first, e.g. "archive Archive" / "unarchive Unarchive"
    return this.page.getByRole('menuitem', { name: new RegExp(`\\b${label}$`) });
  }

  async setShowArchived(on: boolean) {
    const checked = (await this.showArchived.getAttribute('aria-checked')) === 'true';
    if (checked !== on) await this.showArchived.click();
    await expect(this.showArchived).toHaveAttribute('aria-checked', String(on));
    await this.page.waitForLoadState('networkidle');
  }

  /** Creates a client through the UI and waits until it's in the grid. */
  async createClient(name: string, opts: { website?: string } = {}) {
    const popup = new CreateClientPopup(this.page);
    await this.addClientBtn.click();
    await expect(popup.dialog).toBeVisible();
    await popup.name.fill(name);
    if (opts.website) await popup.website.fill(opts.website);
    await popup.save.click();
    await expect(popup.dialog).toBeHidden({ timeout: 30_000 });
    await expect(this.link(name)).toBeVisible({ timeout: 30_000 });
  }

  /** Archives through the row menu + "Yes". Used for test clean-up too. */
  async archiveClient(name: string) {
    await this.openRowMenu(name);
    await this.menuItem('Archive').click();
    const confirm = new ArchiveConfirm(this.page);
    await expect(confirm.dialog).toBeVisible();
    await confirm.yes.click();
    await expect(confirm.dialog).toBeHidden();
    await expect(this.link(name)).toHaveCount(0, { timeout: 30_000 });
  }
}

/** "Create Client" popup (Add Client button). Escape does NOT close it. */
export class CreateClientPopup {
  readonly dialog: Locator;
  readonly title: Locator;
  readonly name: Locator;
  readonly website: Locator;
  readonly location: Locator;
  readonly notes: Locator;
  readonly logoInput: Locator;
  readonly save: Locator;
  readonly cancel: Locator;
  readonly closeX: Locator;
  readonly nameRequired: Locator;
  readonly invalidWebsite: Locator;

  constructor(readonly page: Page) {
    this.dialog = page.locator('mat-dialog-container').filter({ hasText: 'Create Client' });
    this.title = this.dialog.getByText('Create Client', { exact: true });
    this.name = this.dialog.locator('input[formcontrolname="clientname"]');
    this.website = this.dialog.locator('input[formcontrolname="clientwebsite"]');
    this.location = this.dialog.locator('input[formcontrolname="clientlocation"]');
    this.notes = this.dialog.locator('kendo-editor .ProseMirror');
    this.logoInput = this.dialog.locator('input[type="file"]');
    this.save = this.dialog.getByRole('button', { name: 'Save', exact: true });
    this.cancel = this.dialog.getByRole('button', { name: 'Cancel', exact: true });
    this.closeX = this.dialog.locator('mat-icon.dlg-close');
    this.nameRequired = this.dialog.getByText('Client Name is mandatory field');
    this.invalidWebsite = this.dialog.getByText('Invalid website');
  }
}

/**
 * "Edit Client" popup (row menu → Edit Client).
 * Left-hand sections show one at a time: Details, Description, Stage, Ownership, Visibility, Configuration.
 */
export class EditClientPopup {
  readonly dialog: Locator;
  readonly name: Locator;
  readonly website: Locator;
  readonly industry: Locator;
  readonly location: Locator;
  readonly address: Locator;
  readonly description: Locator;
  readonly update: Locator;
  readonly cancel: Locator;
  readonly closeX: Locator;
  readonly nameRequired: Locator;
  readonly invalidWebsite: Locator;

  constructor(readonly page: Page) {
    this.dialog = page.locator('mat-dialog-container').filter({ hasText: 'Edit Client' });
    this.name = this.dialog.locator('input[formcontrolname="clientname"]');
    this.website = this.dialog.locator('input[formcontrolname="clientwebsite"]');
    this.industry = this.dialog.locator('mat-select[formcontrolname="clientindustry"]');
    this.location = this.dialog.locator('input[formcontrolname="clientlocation"]');
    this.address = this.dialog.locator('input[formcontrolname="clientaddress"]');
    this.description = this.dialog.locator('kendo-editor[formcontrolname="clientDescription"] .ProseMirror');
    this.update = this.dialog.getByRole('button', { name: 'Update', exact: true });
    this.cancel = this.dialog.getByRole('button', { name: 'Cancel', exact: true });
    this.closeX = this.dialog.locator('mat-icon.dlg-close');
    this.nameRequired = this.dialog.getByText('Client Name is mandatory field');
    this.invalidWebsite = this.dialog.getByText('Invalid website');
  }

  section(name: 'Details' | 'Description' | 'Stage' | 'Ownership' | 'Visibility' | 'Configuration'): Locator {
    return this.dialog.getByRole('button', { name, exact: true });
  }

  /**
   * Opens Edit Client and waits until the form has finished loading.
   * The popup loads industries, users, client details and stages (~0.5 s each) and fills the form
   * afterwards; typing or clicking Update before that gets overwritten or sends an incomplete save.
   */
  async open(clients: ClientsPage, clientName: string) {
    await clients.openRowMenu(clientName);
    const loads = ['GetAllIndustries', 'GetUsers', 'GetClientHeaderDetails', 'GetClientStages'].map((api) =>
      this.page.waitForResponse((r) => r.url().includes(`/api/${api}`), { timeout: 30_000 }),
    );
    await clients.menuItem('Edit Client').click();
    await expect(this.dialog).toBeVisible();
    await Promise.all(loads);
    await expect(this.name).toHaveValue(clientName);
    await this.page.waitForTimeout(500); // let Angular patch the form after the last response
  }

  visibilityOption(label: 'Public' | 'Private' | 'Confidential'): Locator {
    return this.dialog.locator('mat-radio-button').filter({ hasText: label });
  }
}

/** "Archive confirmation" dialog (row menu → Archive). */
export class ArchiveConfirm {
  readonly dialog: Locator;
  readonly message: Locator;
  readonly yes: Locator;
  readonly no: Locator;

  constructor(readonly page: Page) {
    this.dialog = page.locator('mat-dialog-container').filter({ hasText: 'Archive confirmation' });
    this.message = this.dialog.getByText(/Are you sure you want to archive/);
    this.yes = this.dialog.getByRole('button', { name: 'Yes', exact: true });
    this.no = this.dialog.getByRole('button', { name: 'No', exact: true });
  }
}
