# Channel module contract (v1, 13 Dec 2026; v1.1 15 Dec 2026; v1.2 21 Dec 2026)
Rules: HTTP only (src/http.js). No stealth, no TLS impersonation, no CAPTCHA, no residential proxy. Blocked (401/403/429/430/WAF challenge) = throw BlockedError, never loop. Datacenter proxy rotation only via http.js `rotate:true` and only for Agoda empty-200 pages (max 4 tries).
v1.1: a module may export `transport = 'resi'` (allowed only for the channels in SHARED.md's exception). It then gets `ctx.resi` (src/httpResi.js: impit + RESIDENTIAL, `ctx.resi.client({country, warmup})`, max 3 tries each on a new session, never solves challenges) instead of using ctx.http. Shared paging helper: src/channels/_paging.js.
v1.2: review rows get optional fields `recommend` (bool), `stayVerified` (bool), `tripMonth` ('YYYY-MM'), `reviewKind` (string), `inputSite` (string). All default to null; existing channels need no change. Shared date parsing for Russian/German text dates: src/dates.js (`parseRuDate`, `parseDeDate`, `parseRuMonthYear`). New plain-HTTP channels (HRS, TopHotels, votpusk) read slowly: 1 request at a time per hotel, stop on 403/429 (BlockedError), no residential proxy.

Each channel file `src/channels/<name>.js` exports:
```js
export const id = 'agoda';                 // channel id
export function parseTarget(str) {}        // URL or id string -> { channel, hotelId, extra } | null
export async function* fetchReviews(target, opts, ctx) {}
//   yields normalized rows built with makeReview() from src/schema.js, NEWEST FIRST when possible
//   opts: { maxReviews, sinceDate (Date|null), includeReviewerNames, language, knownIds:Set, stopAtDate:Date|null }
//   ctx:  { http, log }  (http = createHttp() from src/http.js)
//   must stop when maxReviews reached. Old or known reviews (sinceDate/stopAtDate/knownIds): skip them, and stop only after a
//   full page of them, with stopRule() from _paging.js (v1.3). opts.resume = an earlier run was cut short: known ids do not stop.
//   may set ctx.partial = true and ctx.partialReason when pages are missing.
//   ctx.hotelMeta = { hotelName, totalReviews, avgRating10, url } when known.
```
Agoda module yields rows for provider 332 (source 'agoda') and 3038 (source 'booking', via 'agoda').
Tests: `node --test test/` using fixtures in test/fixtures (real Phase 0 responses). No network in unit tests.

v1.4 (0.18): a value the site gives as a day only is passed as that day (`2026-01-25`, or midnight with the site's own offset) and stays that day in the row; only real times are converted to UTC. `text` holds the guest's own words: a machine translation goes to `textTranslated` with `text: null`. `makeReview` cleans HTML codes and control characters, and with names off also drops reviewer profile links, guest photos and names in the hotel's reply. Checks of what the customer typed belong in `src/inputcheck.js` (no network, nothing charged). Error rows of a whole line (no `source`) become the run's last status message; `HOTEL_NOT_FOUND` may carry `suggestions`.

v1.5 (0.20): `opts.recheck` (set with `onlyNew` + `includeUpdates`) hands already delivered reviews back to the caller, which compares fingerprints (`signature` / `changesOf` in `src/state.js`); a channel only has to pass its opts to `stopRule()`. With a date limit a known review does not count as old. A channel whose site gives relative dates sets `datePrecision: 'estimated'`. `changeType` and `changedFields` are set by the caller, never by a channel.
