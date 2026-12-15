# STATUS — Hotels Reviews Scraper (DigitLab)
Updated: 2026-12-15 11:40 (Dubai)

- Phase: v0.1 LIVE (public, latest = 0.1.11). v0.2 built as tag `beta` (0.2.1), not published yet. Gate: Ahmed's OK to make 0.2 the default build.
- v0.2 adds: Booking.com direct (`booking:<id>`), Airbnb, HolidayCheck. TripAdvisor coded but OFF (`TRIPADVISOR_ENABLED`) until Ahmed OKs the cookie flow. Expedia/Hotels.com = NO-GO (Akamai sensor). Google = v0.4. Rakuten = v0.2.x.
- Rule change 15 Dec (Ahmed): residential proxy + TLS impersonation (impit) allowed for Booking direct, Google, TripAdvisor, Expedia, HolidayCheck — Reviews actor only. Never CAPTCHA/JS-challenge solving. See SHARED.md.
- Live beta test 15 Dec (run Els0NDcXPRC5llBog): 8 inputs, 420 reviews, all channels OK, residential ~0.2 MB, run cost $0.006.
- Phase 0b results: /mnt/project-files/phase0b/phase0b-results.md (Booking ~$0.0025/1k, HolidayCheck ~$0.005/1k proxy).
- Booking slug URLs can't be mapped to hotel ids (hotel pages behind AWS WAF JS challenge) → still via Agoda pool.
- Plan: https://claude.ai/artifact/BD1ZwgVgGjPcN7Gs4cvzKA · Shared rules: SHARED.md · Sister: Ahmed-Mokhtar12/hotels-rates-actor
- Apify spend this month ≈ $1.2 / cap $10.
