# Apify Store listing – Hotel Reviews Aggregator (keyword refresh, 22 Dec 2026)

Applied with the Apify API (actor-level fields) only after Ahmed's OK.

| Field | Value | Length |
|---|---|---|
| title | Hotel Reviews Aggregator: Google, Booking, Expedia & 16 more | 60 |
| description | Hotel reviews aggregator for 19 sites: Google, Booking, Expedia, TripAdvisor, Agoda, Trip.com, Airbnb, HolidayCheck, HRS, Jalan, Naver, Yanolja & more in one clean dataset. | 172 |
| seoTitle | Hotel Reviews Aggregator: 19 Review Sites in One Dataset | 56 |
| seoDescription | Scrape and monitor hotel reviews from Google, Booking.com, Expedia, TripAdvisor, Agoda, Trip.com, Airbnb, HolidayCheck, HRS, Jalan, Naver & more. Type a hotel name, get one clean dataset. | 187 |
| categories | TRAVEL, AI (was TRAVEL, ECOMMERCE, AUTOMATION) | |
| picture | https://api.apify.com/v2/key-value-stores/prUGrBeq3dOwoOMth/records/icon.png | 512×512 |
| exampleRunInput | {"hotels":["Atlantis The Palm Dubai","agoda:40316044"],"maxReviewsPerHotel":10} | |

Store tags are auto-assigned by Apify from the listing (Console shows no manual edit, only "Give feedback"). Current: Brand monitoring, Collect reviews & ratings, Research markets & competitors, Travel & hospitality, Reviews, Booking.com.

Status: PUBLISHED 16 Dec 2026 (latest 0.8.8). Icon uploaded via Console (Apify accepts only its own image-upload URLs).

Screenshots for README live in public key-value store `hotel-reviews-readme-assets` (prUGrBeq3dOwoOMth): icon.png, shot1.png (reviews table), shot2.png (auto-match), shot3.png (Slack digest). Source HTML: built from run ZaQVaA5hS8Yk38ILS.

Publish steps: (1) push the same files into version 0.8 (keeps Ahmed's secret ANTHROPIC_API_KEY) or re-add the secret on 0.9, (2) build, tag latest (send ALL tags in taggedBuilds), (3) PUT actor fields above, (4) smoke run with the default input.

## Search keyword strategy (22 Dec 2026, Ahmed agreed)

Angle: quality and coverage, not price (price stays $1.50/1k; single-site rivals go as low as $0.20/1k on Booking and $0.42/1k on TripAdvisor, so no "cheapest" claims).

Live Store search check (api.apify.com/v2/store, top 100 only), before this refresh: not in the top 100 for "hotel reviews", "hotel reviews scraper", "hotel reviews aggregator", "agoda reviews", "naver place reviews", "hrs", "tophotels". Found for site names with few rivals: ostrovok reviews #3, yanolja #4, orbitz reviews #6, yanolja reviews #8, jalan #12, vrbo reviews #17, rakuten travel #24, wotif reviews #39, holidaycheck reviews #40, traveloka reviews #42, hostelworld reviews #45, hotels.com reviews #50, expedia reviews #65, trip.com reviews #88.

Targets in order: 1) "hotel reviews aggregator" / "hotel review aggregator" (word now in title, description, SEO title, README H1; leaders h_reviews 18 users, clearpath 1 user), 2) small-site names (HRS, TopHotels, Naver, Yanolja, Jalan, Ostrovok, Orbitz, Wotif, Vrbo), 3) "hotel reviews" once we have users and ratings. Re-check weekly with the same script.
