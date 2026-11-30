import { expect, type Locator, type Page, type Response } from '@playwright/test';

export const SEARCH_API = 'GetCandidatesListFromResumeDatabase';

export type Coords = { lat: number; lon: number };
export type CardInfo = { name: string; location: string; coords: Coords | null; text: string };

const EARTH_RADIUS_MI = 3958.8;
const toRad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in miles. */
export function distanceMi(a: Coords, b: Coords): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_MI * Math.asin(Math.sqrt(h));
}

export const KM_PER_MI = 1.609344;

/** Page object for /resume-database/collaborative-search */
export class ResumeDbPage {
  readonly keyword: Locator;
  readonly searchBtn: Locator;
  readonly clearBtn: Locator;
  readonly locationInput: Locator;
  readonly locationChip: Locator;
  readonly locationChipRemove: Locator;
  readonly postalInput: Locator;
  readonly postalChip: Locator;
  readonly unit: Locator;
  readonly radius: Locator;
  readonly radiusHint: Locator;
  readonly booleanHint: Locator;
  readonly searchTipsBtn: Locator;
  readonly cards: Locator;
  readonly matchingCount: Locator;

  constructor(readonly page: Page) {
    this.keyword = page.locator('#resumeDbKeywordInput');
    this.searchBtn = page.locator('button.filter-search-btn');
    // Filters panel has two "Clear" buttons (header + footer); either works.
    this.clearBtn = page.getByRole('button', { name: 'Clear', exact: true }).first();
    this.locationInput = page.locator('app-location-input input');
    this.locationChip = page.locator('app-location-input .lci-badge');
    this.locationChipRemove = page.locator('app-location-input button.lci-remove');
    this.postalInput = page.locator('app-postal-code-input input');
    this.postalChip = page.locator('app-postal-code-input');
    this.unit = page.locator('#resumeDbRadiusUnit');
    this.radius = page.locator('#resumeDbRadiusValue');
    this.radiusHint = page.getByText('Select a city or enter a ZIP code to enable radius search.');
    this.booleanHint = page.getByText('Boolean search supported');
    this.searchTipsBtn = page.getByRole('button', { name: 'View search tips' });
    this.cards = page.locator('div.candidate-card');
    this.matchingCount = page.getByText(/[\d,]+ Matching prospects/);
  }

  async goto() {
    await this.page.goto('/resume-database/collaborative-search');
    await expect(this.keyword).toBeVisible({ timeout: 30_000 });
  }

  // ---------- search execution ----------

  private waitForSearch(): Promise<Response> {
    return this.page.waitForResponse(
      (r) => r.url().includes(SEARCH_API) && r.request().method() === 'POST',
      { timeout: 60_000 },
    );
  }

  /** Click the filter-panel Search button and wait for the API + grid render. */
  async runSearch(): Promise<{ response: Response; payload: any; records: any[] }> {
    const wait = this.waitForSearch();
    await this.searchBtn.scrollIntoViewIfNeeded();
    await this.searchBtn.click();
    return this.settle(await wait);
  }

  /** Type a keyword / boolean query and submit with Enter. */
  async keywordSearch(query: string) {
    await this.keyword.fill(query);
    const wait = this.waitForSearch();
    await this.keyword.press('Enter');
    return this.settle(await wait);
  }

  private async settle(response: Response) {
    expect(response.status(), 'search API status').toBe(200);
    const payload = response.request().postDataJSON();
    const body = await response.json();
    const records: any[] = Array.isArray(body) ? body : body?.data ?? body?.items ?? [];
    // Grid re-renders after the response; wait for either cards or the empty state.
    await expect(
      this.cards.first().or(this.page.getByText('No records available.').first()),
    ).toBeVisible();
    return { response, payload, records };
  }

  async matchingProspects(): Promise<number> {
    const txt = (await this.matchingCount.first().innerText()).replace(/,/g, '');
    return Number(txt.match(/(\d+)/)![1]);
  }

  // ---------- location / radius ----------

  async chooseLocation(typed: string, suggestion: string | RegExp) {
    await this.locationInput.scrollIntoViewIfNeeded();
    await this.locationInput.click();
    await this.locationInput.pressSequentially(typed, { delay: 50 });
    await this.page.getByRole('option', { name: suggestion }).first().click();
    await expect(this.locationChip).toBeVisible();
  }

  async choosePostal(zip: string, suggestion: string | RegExp) {
    await this.postalInput.scrollIntoViewIfNeeded();
    await this.postalInput.click();
    await this.postalInput.pressSequentially(zip, { delay: 50 });
    await this.page.getByRole('option', { name: suggestion }).first().click();
  }

  /** Kendo dropdowns render their list in a popup; options are .k-list-item. */
  private async pickKendo(dropdown: Locator, value: string) {
    await dropdown.scrollIntoViewIfNeeded();
    await dropdown.click();
    const option = this.page.locator('.k-list-item').filter({ hasText: new RegExp(`^\\s*${escapeRe(value)}\\s*$`) });
    await option.first().click();
    await expect(dropdown).toContainText(value);
  }

  async kendoOptions(dropdown: Locator): Promise<string[]> {
    await dropdown.scrollIntoViewIfNeeded();
    await dropdown.click();
    const items = this.page.locator('.k-list-item');
    await expect(items.first()).toBeVisible();
    const texts = (await items.allInnerTexts()).map((t) => t.trim());
    await this.page.keyboard.press('Escape');
    return texts;
  }

  setUnit(u: 'mi' | 'km') {
    return this.pickKendo(this.unit, u);
  }
  setRadius(r: string) {
    return this.pickKendo(this.radius, r);
  }

  // ---------- results ----------

  async cardInfos(): Promise<CardInfo[]> {
    const texts = await this.cards.allInnerTexts();
    return texts.map((text) => {
      const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
      const m = text.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
      return {
        name: lines[1] ?? '',
        location: lines[2] ?? '',
        coords: m ? { lat: Number(m[1]), lon: Number(m[2]) } : null,
        text: text.toLowerCase(),
      };
    });
  }
}

export function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Whole-record text match used to verify boolean operators against the API response. */
export function recordHas(record: unknown, term: string): boolean {
  const t = JSON.stringify(record).toLowerCase();
  const w = term.toLowerCase();
  if (w.endsWith('*')) return new RegExp(`\\b${escapeRe(w.slice(0, -1))}`).test(t);
  if (w.includes(' ')) return t.includes(w);
  return new RegExp(`\\b${escapeRe(w)}\\b`).test(t);
}
