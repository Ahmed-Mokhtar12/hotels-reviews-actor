# Channel module contract (FROZEN v1, 13 Dec 2026)
Rules: HTTP only (src/http.js). No stealth, no TLS impersonation, no CAPTCHA, no residential proxy. Blocked (401/403/429/430/WAF challenge) = throw BlockedError, never loop. Datacenter proxy rotation only via http.js `rotate:true` and only for Agoda empty-200 pages (max 4 tries).

Each channel file `src/channels/<name>.js` exports:
```js
export const id = 'agoda';                 // channel id
export function parseTarget(str) {}        // URL or id string -> { channel, hotelId, extra } | null
export async function* fetchReviews(target, opts, ctx) {}
//   yields normalized rows built with makeReview() from src/schema.js, NEWEST FIRST when possible
//   opts: { maxReviews, sinceDate (Date|null), includeReviewerNames, language, knownIds:Set, stopAtDate:Date|null }
//   ctx:  { http, log }  (http = createHttp() from src/http.js)
//   must stop when maxReviews reached, or review date < sinceDate/stopAtDate, or knownIds hit (onlyNew).
//   may set ctx.partial = true and ctx.partialReason when pages are missing.
//   ctx.hotelMeta = { hotelName, totalReviews, avgRating10, url } when known.
```
Agoda module yields rows for provider 332 (source 'agoda') and 3038 (source 'booking', via 'agoda').
Tests: `node --test test/` using fixtures in test/fixtures (real Phase 0 responses). No network in unit tests.
