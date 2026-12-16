# STATUS — Hotels Reviews Scraper (DigitLab)
Updated: 2026-12-16 17:30 (Dubai)

- Store growth (16 Dec, plan approved by Ahmed: https://claude.ai/artifact/5Y1ATGpFdNgcHDcg1PeroK): listing refresh built as version 0.9 tag `listing` (0.9.2, on top of Traveloka PR 10): README v2 with screenshots + 5 presets, grouped input form, default input = name + agoda:40316044 (5/5 runs OK, 8–62 s), `avgRating10Returned` in summary rows, Agoda review rows get hotelName. Store fields + icon in store-listing.md, waiting on Ahmed's publish OK. Next: n8n template, outreach drafts, tier discounts.

- v0.8.6 BETA (build ycKhOKJjgHZU3f6C9, tag beta; latest still 0.8.4): + Traveloka = 16 channels. Pure HTTP via resi SG + impit: POST /api/v2/user/context/web (x-domain user) sets tvl/tvs/tvo cookies, then POST /api/v2/hotel/getHotelReviews (x-domain accomContent, skip/top 50). No CAPTCHA, no browser. Full run kRCRdTuXvPjYQT7s0 = 2,020/2,020 reviews, $0.023. MakeMyTrip still blocked (Akamai fake '200-OK' even for real headless Chrome + resi). Publish waits for Ahmed's OK.
- v0.8 LIVE (latest = 0.8.1 CwMcsOa4skQBl2qek, published 16 Dec 16:12 Dubai; 0.7→v07; smoke wAm5zNeGgI4qUdE10 OK): + Vrbo (and Abritel/Fewo-direkt/Stayz/Bookabach) via the Expedia channel, input = Vrbo link with ?expediaPropertyId= or vrbo:<id> (run ctMhTEu76fNfRM0v5 OK, 41/41). vrbo.com itself = Akamai 429 on all brands. MakeMyTrip (Akamai CAPTCHA on hotel page + API 'Access Denied') and Traveloka (DataDome device check) = NOT supported (need CAPTCHA solving). Ahmed extended the relaxed proxy rule to these 3 on 16 Dec.

- v0.7 LIVE (latest = 0.7.3 dwbPQZhNHizV7pnXP, published 16 Dec 12:51 Dubai; 0.6→v06; smoke gmHJwaC8IylhEgNbq OK): + Jalan (jalan.net, Japan) = 14 channels. Plain HTTP from Apify DC; recent list + archive, newest first; full Fujiya Hotel run Hulr6UPuY0kUTLca4 = 1,883/1,883 reviews (2001→2026), $0.012. Input jalan:<id>, jalan.net/yad<id>/ or English Jalan page. No name search (Japanese names).

- Phase: v0.6 LIVE (latest = 0.6.2, version 0.6 tag latest; 0.5→v05, 0.4→v04). 13 channels; name auto-match on 9; filters; monitor mode (stateKey, DIGEST, Slack/webhook, alertBelowRating); language detection; optional AI summary (customer's own Anthropic key, not live-tested yet). Smoke run IblJUWNXl5bBIKMGK OK. PR 6 merged.
- Next: test AI summary with a real key; v0.7 (Jalan; Vrbo/MakeMyTrip/Traveloka need Ahmed's rule OK); bundled pricing change ($0.50/1k Google/Booking event + AI summary event; Apify allows 1 price change/month, live after 14 days).
- Plan v0.4.x–v0.7: https://claude.ai/artifact/JhjyH8je8uB4CbLd1CHrG3
- (15 Dec) Phase: v0.2 LIVE (public, latest = 0.2.2, published 15 Dec 11:33). v0.3 (TripAdvisor ON + Rakuten Travel) built as `beta` 0.3.3, live-tested (TripAdvisor 3 hotels 300 reviews; Rakuten 2 hotels 120 reviews); waits on Ahmed's publish OK.
- v0.2 adds: Booking.com direct (`booking:<id>`), Airbnb, HolidayCheck. TripAdvisor: Ahmed OK'd the cookie flow 15 Dec 11:36 → ON in v0.3. Expedia/Hotels.com = NO-GO (Akamai sensor). Google = v0.4. Rakuten = done in v0.3.
- Rule change 15 Dec (Ahmed): residential proxy + TLS impersonation (impit) allowed for Booking direct, Google, TripAdvisor, Expedia, HolidayCheck — Reviews actor only. Never CAPTCHA/JS-challenge solving. See SHARED.md.
- Live beta test 15 Dec (run Els0NDcXPRC5llBog): 8 inputs, 420 reviews, all channels OK, residential ~0.2 MB, run cost $0.006.
- Phase 0b results: /mnt/project-files/phase0b/phase0b-results.md (Booking ~$0.0025/1k, HolidayCheck ~$0.005/1k proxy).
- Booking slug URLs can't be mapped to hotel ids (hotel pages behind AWS WAF JS challenge) → still via Agoda pool.
- Plan: https://claude.ai/artifact/BD1ZwgVgGjPcN7Gs4cvzKA · Shared rules: SHARED.md · Sister: Ahmed-Mokhtar12/hotels-rates-actor
- Apify spend this month ≈ $1.2 / cap $10.
