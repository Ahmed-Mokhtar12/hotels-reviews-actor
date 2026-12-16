# Apify Store listing – Hotel Reviews Scraper (v0.9 refresh, 16 Dec 2026)

Applied with the Apify API (actor-level fields) only after Ahmed's OK.

| Field | Value | Length |
|---|---|---|
| title | Hotel Reviews Scraper: Google, Booking, Expedia, TripAdvisor | 60 |
| description | Hotel review aggregator: Google, Booking, Expedia, TripAdvisor, Agoda, Trip.com, Airbnb + 9 more in one dataset. Type a hotel name. From $1.50/1k reviews. | 154 |
| seoTitle | Hotel Review Aggregator: 16 Sites, One Dataset \| $1.50/1k | 57 |
| seoDescription | Scrape hotel reviews from Google, Booking.com, Expedia, TripAdvisor, Agoda, Trip.com, Airbnb and 9 more in one dataset. Search by hotel name, filter, monitor new reviews. $1.50/1k. | 180 |
| categories | TRAVEL, AI (was TRAVEL, ECOMMERCE, AUTOMATION) | |
| picture | https://api.apify.com/v2/key-value-stores/prUGrBeq3dOwoOMth/records/icon.png | 512×512 |
| exampleRunInput | {"hotels":["Atlantis The Palm Dubai","agoda:40316044"],"maxReviewsPerHotel":10} | |

Store tags are auto-assigned by Apify from the listing (Console shows no manual edit, only "Give feedback"). Current: Brand monitoring, Collect reviews & ratings, Research markets & competitors, Travel & hospitality, Reviews, Booking.com.

Status: PUBLISHED 16 Dec 2026 (latest 0.8.8). Icon uploaded via Console (Apify accepts only its own image-upload URLs).

Screenshots for README live in public key-value store `hotel-reviews-readme-assets` (prUGrBeq3dOwoOMth): icon.png, shot1.png (reviews table), shot2.png (auto-match), shot3.png (Slack digest). Source HTML: built from run ZaQVaA5hS8Yk38ILS.

Publish steps: (1) push the same files into version 0.8 (keeps Ahmed's secret ANTHROPIC_API_KEY) or re-add the secret on 0.9, (2) build, tag latest (send ALL tags in taggedBuilds), (3) PUT actor fields above, (4) smoke run with the default input.
