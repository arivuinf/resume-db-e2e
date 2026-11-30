import { test, expect } from '@playwright/test';
import { ResumeDbPage, recordHas } from './resume-db.page';

/**
 * Boolean operators are verified against the full profile JSON the search API
 * returns (not just the card snippet, which truncates). For each case:
 *   all  – every record must contain every term
 *   any  – every record must contain at least one term
 *   none – no record may contain any term
 */
type Case = { q: string; all?: string[]; any?: string[]; none?: string[]; note?: string };

const CASES: Case[] = [
  { q: 'cobol', all: ['cobol'] },
  { q: 'cobol AND fortran', all: ['cobol', 'fortran'] },
  { q: 'cobol fortran', all: ['cobol', 'fortran'], note: 'space = implicit AND (per search tips)' },
  { q: 'cobol OR fortran', any: ['cobol', 'fortran'] },
  { q: 'cobol NOT fortran', all: ['cobol'], none: ['fortran'] },
  { q: '"mainframe developer"', all: ['mainframe developer'] },
  { q: 'cobo*', all: ['cobo*'] },
  { q: '(cobol OR fortran) AND NOT mainframe', any: ['cobol', 'fortran'], none: ['mainframe'] },
  { q: '(java OR angular) AND "software engineer" NOT intern', all: ['software engineer'], any: ['java', 'angular'], none: ['intern'] },
];

test.describe('Resume Database – boolean search', () => {
  let db: ResumeDbPage;

  test.beforeEach(async ({ page }) => {
    db = new ResumeDbPage(page);
    await db.goto();
  });

  test('boolean hint and search-tips dialog are shown', async ({ page }) => {
    await expect(db.booleanHint).toBeVisible();
    await expect(page.getByText(/AND · OR · NOT/)).toBeVisible();
    await db.searchTipsBtn.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('How Boolean search works');
    await expect(dialog).toContainText('Search covers Job Title, Company and Skills');
    await dialog.getByRole('button', { name: 'Got it' }).click();
    await expect(dialog).toBeHidden();
  });

  test('query is sent verbatim and shown as a filter chip', async ({ page }) => {
    const q = '(java OR angular) AND "software engineer" NOT intern';
    const { payload } = await db.keywordSearch(q);
    expect(payload.filters.boolean_search).toBe(q);
    await expect(page.getByRole('button', { name: q })).toBeVisible();
    expect(await db.matchingProspects()).toBeGreaterThan(0);
  });

  for (const c of CASES) {
    test(`operators: ${c.q}`, async () => {
      if (c.note) test.info().annotations.push({ type: 'note', description: c.note });
      const { records } = await db.keywordSearch(c.q);
      expect(records.length, 'expected results').toBeGreaterThan(0);

      const label = (r: any) => r.full_name ?? `${r.first_name} ${r.last_name}`;
      const missingAll = records.filter((r) => !(c.all ?? []).every((t) => recordHas(r, t))).map(label);
      const missingAny = c.any ? records.filter((r) => !c.any!.some((t) => recordHas(r, t))).map(label) : [];
      const leakedNot = records.filter((r) => (c.none ?? []).some((t) => recordHas(r, t))).map(label);

      expect.soft(missingAll, `records missing a required term ${JSON.stringify(c.all)}`).toEqual([]);
      expect.soft(missingAny, `records with none of ${JSON.stringify(c.any)}`).toEqual([]);
      expect.soft(leakedNot, `records containing excluded term ${JSON.stringify(c.none)}`).toEqual([]);
    });
  }

  test('single term is highlighted in result cards', async () => {
    await db.keywordSearch('cobol');
    const hl = db.cards.first().locator('span.hlxk');
    await expect(hl.first()).toBeVisible();
    for (const t of await hl.allInnerTexts()) expect(t.toLowerCase()).toContain('cobol');
  });

  test('exact phrase is narrower than the same words unquoted', async () => {
    await db.keywordSearch('mainframe developer');
    const loose = await db.matchingProspects();
    await db.keywordSearch('"mainframe developer"');
    const phrase = await db.matchingProspects();
    expect(phrase).toBeLessThanOrEqual(loose);
  });

  for (const bad of ['(cobol AND', 'cobol AND', 'AND OR NOT', '""', '***']) {
    test(`malformed query does not break the page: ${bad}`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await db.keyword.fill(bad);
      await db.keyword.press('Enter');
      // Either a search fires and returns 200, or the UI rejects it – but no crash.
      const resp = await page
        .waitForResponse((r) => r.url().includes('GetCandidatesListFromResumeDatabase'), { timeout: 20_000 })
        .catch(() => null);
      if (resp) expect(resp.status()).toBeLessThan(500);
      expect(errors, 'uncaught page errors').toEqual([]);
      // Page still usable
      await db.keywordSearch('cobol');
      expect(await db.matchingProspects()).toBeGreaterThan(0);
    });
  }

  test('Clear removes the keyword and its chip', async ({ page }) => {
    const q = 'cobol AND fortran';
    await db.keywordSearch(q);
    await expect(page.getByRole('button', { name: q })).toBeVisible();
    await db.clearBtn.click();
    await expect(db.keyword).toHaveValue('');
    await expect(page.getByRole('button', { name: q })).toHaveCount(0);
  });
});
