# SHARED — cross-project decisions (Hotels Reviews + Hotels Rates, DigitLab)
Owner: Ahmed (DigitLab, Dubai). Both actors read this file; change it only for decisions Ahmed made or both projects need.

## Rules (both actors)
- Plain HTTP / public data only. No bot-wall bypass: no stealth, TLS impersonation, CAPTCHA solving, residential proxies or retry loops on blocks. Apify **datacenter** proxy rotation is allowed only for flaky empty responses (max 4 tries).
- **Exception (Ahmed, 15 Dec 2026, Reviews actor only):** Booking.com direct, Google, TripAdvisor, Expedia/Hotels.com and HolidayCheck may use Apify residential proxy + TLS impersonation (impit), max 3 tries per page each on a new session, plus a run-level circuit breaker and a per-run proxy MB limit. Still never: CAPTCHA solving, JS-challenge solving, stealth browsers, unblocker services. The Rates actor keeps the plain rule unless Ahmed says otherwise.
- Blocked channel = free error row, message "not supported yet". No logins, no owner portals. robots.txt is not a gate.
- Never touch the Two Seasons / Khalidiya production server (srv1095066).
- Publish and paid spend above the cap need Ahmed's explicit OK. Spend cap: $10 Apify credit per actor build.

## Naming / Store
- Publisher: DigitLab. Titles: "Hotel Reviews Scraper – Agoda, Booking.com, Trip.com, Hostelworld"; Rates: "Hotel Rates Scraper – …" (same pattern).
- Brands by name only, no logos, "not affiliated with" disclaimer.

## Output conventions (keep both actors compatible for a later bundle)
- Every row has `rowType` ('review' | 'rate' | 'hotelSummary' | 'error'), `source` (channel), `via` (where it was read), `hotelId` (string, id on that channel), `hotelName`, `hotelUrl`, `scrapedAt`.
- Dates: ISO 8601 UTC strings. Ratings: raw `rating` + `ratingScale` + normalized `rating10`.
- `hotelSummary` and `error` rows are free; error rows: `errorCode`, `message`, `supported` (false = channel not supported).
- Channel ids: agoda, booking, tripcom, hostelworld, airbnb, holidaycheck, tripadvisor (reviews); rates actor adds its own engine ids.
- Personal data: reviewer names ON by default, input `includeReviewerNames` to turn off.

## Pricing (PPE)
- Reviews: $1.50 per 1,000 review rows (event `review`). Ahmed: "don't worry about pricing"; margin target ≥ 60%.
- Price increases need 14 days' notice on Apify, so decide extra events before the first paying user.

## Bundle (later)
- After both are live: one "Hotel Intelligence" bundle or a shared input format (same `hotels` list of URLs/ids/names).
