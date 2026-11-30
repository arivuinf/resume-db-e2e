# Resume Database – radius & boolean search (Playwright)

Tests for `/resume-database/collaborative-search` on staging.

## Run

```bash
npm install
npx playwright install chromium
npm run auth        # a browser opens: log in, then close it → saves .auth/user.json
npm run test:ui     # Playwright UI mode
```

`BASE_URL=... npm run test:ui` to point at another environment. Re-run `npm run auth` when the session expires.

## What's covered

**radius-search.spec.ts**: controls disabled without a location; enabling after city/ZIP; default 25 mi; mi/km option lists;
5/25/100 mi and 10 km results checked by real distance (haversine on card lat/long); larger radius reaches farther;
"Disabled" = exact city; ZIP 10001 + 25 km; chip removal disables radius; radius resets on a new location.

**boolean-search.spec.ts**: hint + tips dialog; query sent verbatim in `filters.boolean_search` and shown as a chip;
AND / implicit AND / OR / NOT / "phrase" / wildcard / grouping, each checked against the **full API records**
(the card text is truncated); highlight; phrase vs. unquoted; malformed queries don't crash; Clear.

## Expected failures (bugs found on staging, 26 Nov 2026)

- `operators: (cobol OR fortran) AND NOT mainframe` and `... NOT intern`: positive terms match anywhere in the profile,
  including past job titles and summaries, but NOT excludes only within the documented scope (current title, company and skills).
  So a profile with a past "Intern" job, shown on its card, still comes back for `NOT intern`.
- `re-adding a location resets radius...`: unit/radius from a removed location carry over to the next one.

Notes: the Matching prospects count is capped at 5,000, so the tests check result contents, not counts.
Changing Unit/Radius doesn't re-run the search. You have to click **Search**, and the helpers do this.
