# STATUS — Hotels Reviews Scraper (DigitLab)
Updated: 2026-12-14 19:20 (Dubai)

- Phase: v0.1 READY for publish review. Gate: Ahmed's OK to publish (+ Apify KYC/payout done on his side).
- Private actor: ahmed.mokhtar12/hotels-reviews-scraper (id pzqeBqboL7YKscNSf, isPublic false). Daily canary schedule 5NQXXGYDb9fqgK4sw (06:00 Dubai).
- Live results: 20-hotel test 19/20 OK; 50-hotel test 12,961 reviews in 15 min; cost ≈ $0.007 per 1k reviews (price $1.50/1k → ~99% margin).
- Channels v0.1: Agoda, Booking.com (via Agoda pool), Trip.com (via Ctrip API, English), Hostelworld. Not supported yet (free error row): TripAdvisor, Expedia/Hotels.com, Google, HolidayCheck, Airbnb.
- Known limits: Agoda returns empty pages ~60–75% of calls; actor re-asks (backoff, last 4 via datacenter proxy), skips dead pages, flags `partial`. Name search is conservative (≥0.6 match).
- v0.2 candidates (probed GO): Airbnb (public API key, hash changes), Naver Place, Rakuten Travel HTML, Ostrovok, Yanolja. Blocked: Traveloka, Despegar, MakeMyTrip, Goibibo, Expedia, Hostelz, Fliggy. See /mnt/project-files/v02-probes.md.
- Next after publish: v0.2 Airbnb + Naver modules; weekly Store analytics.
- Blockers: none (publish waits on Ahmed).
- Apify spend: ~$0.22 / cap $10.
- Plan: https://claude.ai/artifact/DnQzxRupPuZUAe1s2JU38Q · Shared rules: SHARED.md · Sister: Ahmed-Mokhtar12/hotels-rates-actor
