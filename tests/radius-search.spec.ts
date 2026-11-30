import { test, expect } from '@playwright/test';
import { ResumeDbPage, distanceMi, KM_PER_MI, type Coords } from './resume-db.page';

// Reference points (geocoder centers). Card coords are rounded to 2 dp (~0.4 mi),
// and the app's geocoded center may differ slightly from these, so allow slack.
const CHICAGO: Coords = { lat: 41.8781, lon: -87.6298 };
const NYC_10001: Coords = { lat: 40.7506, lon: -73.9972 };
const TOLERANCE_MI = 1.5;

test.describe('Resume Database – radius search', () => {
  let db: ResumeDbPage;

  test.beforeEach(async ({ page }) => {
    db = new ResumeDbPage(page);
    await db.goto();
  });

  test('radius controls are disabled until a city or ZIP is chosen', async () => {
    await expect(db.radiusHint).toBeVisible();
    await expect(db.unit).toHaveAttribute('aria-disabled', 'true');
    await expect(db.radius).toHaveAttribute('aria-disabled', 'true');
  });

  test('choosing a city adds a chip and enables radius (default 25 mi)', async () => {
    await db.chooseLocation('Chicago', /^Chicago, IL, USA$/);
    await expect(db.locationChip).toContainText('Chicago, IL, USA');
    await expect(db.unit).not.toHaveAttribute('aria-disabled', 'true');
    await expect(db.radius).not.toHaveAttribute('aria-disabled', 'true');
    await expect(db.unit).toContainText('mi');
    await expect(db.radius).toContainText('25 mi');
  });

  test('radius options follow the selected unit', async () => {
    await db.chooseLocation('Chicago', /^Chicago, IL, USA$/);
    expect(await db.kendoOptions(db.unit)).toEqual(['mi', 'km']);
    expect(await db.kendoOptions(db.radius)).toEqual(['5 mi', '10 mi', '25 mi', '50 mi', '100 mi', 'Disabled']);
    await db.setUnit('km');
    expect(await db.kendoOptions(db.radius)).toEqual(['10 km', '25 km', '50 km', '100 km', '150 km', 'Disabled']);
  });

  for (const miles of [5, 25, 100]) {
    test(`Chicago + ${miles} mi: every result is within ${miles} mi`, async () => {
      await db.chooseLocation('Chicago', /^Chicago, IL, USA$/);
      await db.setRadius(`${miles} mi`);
      const { payload } = await db.runSearch();
      test.info().attach('request', { body: JSON.stringify(payload, null, 2), contentType: 'application/json' });
      expect(JSON.stringify(payload).toLowerCase()).toContain('chicago');

      const cards = await db.cardInfos();
      expect(cards.length, 'expected some results near Chicago').toBeGreaterThan(0);
      const outside = cards
        .filter((c) => c.coords)
        .map((c) => ({ ...c, d: distanceMi(CHICAGO, c.coords!) }))
        .filter((c) => c.d > miles + TOLERANCE_MI)
        .map((c) => `${c.name} – ${c.location} – ${c.d.toFixed(1)} mi`);
      expect(outside, `results outside ${miles} mi`).toEqual([]);
    });
  }

  test('a larger radius reaches farther than a smaller one', async () => {
    await db.chooseLocation('Chicago', /^Chicago, IL, USA$/);
    const maxDist = async () =>
      Math.max(...(await db.cardInfos()).filter((c) => c.coords).map((c) => distanceMi(CHICAGO, c.coords!)));

    await db.setRadius('5 mi');
    await db.runSearch();
    const small = await maxDist();

    await db.setRadius('100 mi');
    await db.runSearch();
    const large = await maxDist();

    expect(large).toBeGreaterThan(small);
  });

  test('km unit: Chicago + 10 km keeps results within ~6.2 mi', async () => {
    await db.chooseLocation('Chicago', /^Chicago, IL, USA$/);
    await db.setUnit('km');
    await db.setRadius('10 km');
    await db.runSearch();
    const limitMi = 10 / KM_PER_MI;
    const cards = await db.cardInfos();
    expect(cards.length).toBeGreaterThan(0);
    for (const c of cards.filter((c) => c.coords)) {
      expect(distanceMi(CHICAGO, c.coords!), `${c.name} (${c.location})`).toBeLessThanOrEqual(limitMi + TOLERANCE_MI);
    }
  });

  test('radius "Disabled" returns only exact-city matches', async () => {
    await db.chooseLocation('Chicago', /^Chicago, IL, USA$/);
    await db.setRadius('Disabled');
    await db.runSearch();
    const cards = await db.cardInfos();
    expect(cards.length).toBeGreaterThan(0);
    const notChicago = cards.filter((c) => !/chicago/i.test(c.location)).map((c) => `${c.name} – ${c.location}`);
    expect(notChicago).toEqual([]);
  });

  test('ZIP 10001 + 25 km: every result is within 25 km', async () => {
    await db.choosePostal('10001', /10001 New York, NY, USA/);
    await expect(db.radius).not.toHaveAttribute('aria-disabled', 'true');
    await db.setUnit('km');
    await db.setRadius('25 km');
    const { payload } = await db.runSearch();
    test.info().attach('request', { body: JSON.stringify(payload, null, 2), contentType: 'application/json' });

    const limitMi = 25 / KM_PER_MI;
    const cards = await db.cardInfos();
    expect(cards.length).toBeGreaterThan(0);
    for (const c of cards.filter((c) => c.coords)) {
      expect(distanceMi(NYC_10001, c.coords!), `${c.name} (${c.location})`).toBeLessThanOrEqual(limitMi + TOLERANCE_MI);
    }
  });

  test('removing the location chip disables radius again', async () => {
    await db.chooseLocation('Chicago', /^Chicago, IL, USA$/);
    await expect(db.radius).not.toHaveAttribute('aria-disabled', 'true');
    await db.locationChipRemove.click();
    await expect(db.locationChip).toHaveCount(0);
    await expect(db.unit).toHaveAttribute('aria-disabled', 'true');
    await expect(db.radius).toHaveAttribute('aria-disabled', 'true');
  });

  test('re-adding a location resets radius to the 25 mi default', async () => {
    // Observed on staging 26 Nov 2026: after removing the chip, the previous unit/radius
    // (e.g. km / Disabled) carries over to the next location instead of resetting.
    await db.chooseLocation('Chicago', /^Chicago, IL, USA$/);
    await db.setUnit('km');
    await db.setRadius('Disabled');
    await db.locationChipRemove.click();
    await db.chooseLocation('Chicago', /^Chicago, IL, USA$/);
    await expect(db.unit).toContainText('mi');
    await expect(db.radius).toContainText('25 mi');
  });
});
